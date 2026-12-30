#!/usr/bin/env python3
"""
UMEDT v3.0.0 — Automated CI Trainer for Real-Patient PTB-XL 1D-ResNet (TFLite).

Downloads the official PhysioNet PTB-XL v1.0.3 dataset (21,837 clinical 12-lead ECGs @ 100 Hz),
trains a fast, mobile-optimized Depthwise-Separable 1D-ResNet matching EcgResNetTfliteEngine.kt:
  - Input:  [1, 1000, 12] float32 in mV @ 100 Hz (leads I, II, III, aVR, aVL, aVF, V1..V6)
  - Output: [1, 28] float32 multi-label sigmoid probabilities (PTBXL_LABELS)

Exports FP16-quantized `android/app/src/main/assets/models/ecg_resnet_ptbxl.tflite` (~0.7–1.5 MB)
plus `android/app/src/main/assets/models/ecg_resnet_ptbxl_meta.json`.
"""
import ast
import json
import os
import time
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd
import tensorflow as tf
import wfdb
from sklearn.metrics import roc_auc_score

PTBXL_URL = (
    "https://physionet.org/static/published-projects/ptb-xl/"
    "ptb-xl-a-large-publicly-available-electrocardiography-dataset-1.0.3.zip"
)
WORK_DIR = Path(os.environ.get("PTBXL_WORK_DIR", "/tmp/ptbxl_ci"))
OUT_MODEL = Path("android/app/src/main/assets/models/ecg_resnet_ptbxl.tflite")
OUT_META = Path("android/app/src/main/assets/models/ecg_resnet_ptbxl_meta.json")

# Must match EcgResNetTfliteEngine.PTBXL_LABELS in Kotlin 1:1!
PTBXL_LABELS = [
    "NORM", "MI", "STTC", "CD", "HYP",
    "AMI", "IMI", "LMI", "PMI", "NST_",
    "ISCA", "ISCI", "ISC_", "LAFB_LPFB", "IRBBB",
    "AVB", "IVCD", "CRBBB", "CLBBB", "WPW",
    "ILBBB", "LVH", "LAO_LAE", "RVH", "RAO_RAE",
    "SEHYP", "AFIB", "AFLT",
]
SUBCLASS_MAP = {
    "LAFB/LPFB": "LAFB_LPFB",
    "LAO/LAE": "LAO_LAE",
    "RAO/RAE": "RAO_RAE",
    "IRBBB": "IRBBB",
    "_AVB": "AVB",
    "IVCD": "IVCD",
    "CRBBB": "CRBBB",
    "CLBBB": "CLBBB",
    "WPW": "WPW",
    "ILBBB": "ILBBB",
    "LVH": "LVH",
    "RVH": "RVH",
    "SEHYP": "SEHYP",
    "AMI": "AMI",
    "IMI": "IMI",
    "LMI": "LMI",
    "PMI": "PMI",
    "NST_": "NST_",
    "ISCA": "ISCA",
    "ISCI": "ISCI",
    "ISC_": "ISC_",
}


def download_and_extract_ptbxl() -> Path:
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    zip_path = WORK_DIR / "ptbxl.zip"
    extract_root = WORK_DIR / "extracted"

    if not zip_path.exists():
        print(f"[1/5] Downloading PTB-XL v1.0.3 from PhysioNet -> {zip_path} ...")
        req = urllib.request.Request(PTBXL_URL, headers={"User-Agent": "UMEDT-CI-Trainer/3.0"})
        with urllib.request.urlopen(req, timeout=300) as resp, open(zip_path, "wb") as f:
            while True:
                chunk = resp.read(1024 * 1024)
                if not chunk:
                    break
                f.write(chunk)
        print(f"Downloaded {zip_path.stat().st_size / 1e6:.1f} MB")

    # Extract ONLY metadata CSVs + records100/ (skips 2.5 GB records500/ to stay ultra-fast!)
    base_dir = None
    with zipfile.ZipFile(zip_path, "r") as zf:
        members = [
            m for m in zf.namelist()
            if m.endswith("ptbxl_database.csv")
            or m.endswith("scp_statements.csv")
            or "/records100/" in m
        ]
        print(f"[2/5] Extracting {len(members)} records100 + metadata files ...")
        zf.extractall(extract_root, members=members)

    for p in extract_root.rglob("ptbxl_database.csv"):
        base_dir = p.parent
        break
    if base_dir is None:
        raise RuntimeError("ptbxl_database.csv not found after extraction")
    return base_dir


def load_dataset(base_dir: Path):
    print("[3/5] Loading 21,837 12-lead 100 Hz waveforms & 28-class targets ...")
    df = pd.read_csv(base_dir / "ptbxl_database.csv", index_col="ecg_id")
    df["scp_codes"] = df["scp_codes"].apply(ast.literal_eval)

    scp_df = pd.read_csv(base_dir / "scp_statements.csv", index_col=0)
    diag_df = scp_df[scp_df["diagnostic"] == 1.0]

    label_to_idx = {lbl: i for i, lbl in enumerate(PTBXL_LABELS)}
    n = len(df)
    X = np.zeros((n, 1000, 12), dtype=np.float32)
    Y = np.zeros((n, len(PTBXL_LABELS)), dtype=np.float32)
    folds = df["strat_fold"].values

    for row_i, (_, row) in enumerate(df.iterrows()):
        rec_path = str(base_dir / row["filename_lr"])
        sig, _ = wfdb.rdsamp(rec_path)
        if sig.shape == (1000, 12):
            X[row_i] = np.clip(sig.astype(np.float32), -5.0, 5.0)
        else:
            L = min(1000, sig.shape[0])
            C = min(12, sig.shape[1])
            X[row_i, :L, :C] = np.clip(sig[:L, :C].astype(np.float32), -5.0, 5.0)

        codes = row["scp_codes"]
        for code, likelihood in codes.items():
            if likelihood < 50.0 and code not in ("AFIB", "AFLT"):
                continue
            if code in ("AFIB", "AFLT"):
                Y[row_i, label_to_idx[code]] = 1.0
            if code in diag_df.index:
                sup = str(diag_df.loc[code, "diagnostic_class"])
                sub = str(diag_df.loc[code, "diagnostic_subclass"])
                if sup in label_to_idx:
                    Y[row_i, label_to_idx[sup]] = 1.0
                mapped_sub = SUBCLASS_MAP.get(sub, sub)
                if mapped_sub in label_to_idx:
                    Y[row_i, label_to_idx[mapped_sub]] = 1.0

    # Per-lead zero-mean baseline stabilization matching mobile digitized traces
    X -= np.mean(X, axis=1, keepdims=True)
    return X, Y, folds


def res_block(x, filters: int, kernel_size: int = 7, stride: int = 1):
    shortcut = x
    if stride != 1 or x.shape[-1] != filters:
        shortcut = tf.keras.layers.Conv1D(filters, 1, strides=stride, padding="same", use_bias=False)(shortcut)
        shortcut = tf.keras.layers.BatchNormalization()(shortcut)

    y = tf.keras.layers.SeparableConv1D(filters, kernel_size, strides=stride, padding="same", use_bias=False)(x)
    y = tf.keras.layers.BatchNormalization()(y)
    y = tf.keras.layers.ReLU()(y)
    y = tf.keras.layers.Dropout(0.15)(y)

    y = tf.keras.layers.SeparableConv1D(filters, kernel_size, strides=1, padding="same", use_bias=False)(y)
    y = tf.keras.layers.BatchNormalization()(y)

    out = tf.keras.layers.Add()([shortcut, y])
    return tf.keras.layers.ReLU()(out)


def build_model() -> tf.keras.Model:
    inp = tf.keras.Input(shape=(1000, 12), name="ecg_100hz_mv")
    x = tf.keras.layers.Conv1D(32, 9, strides=2, padding="same", use_bias=False)(inp)
    x = tf.keras.layers.BatchNormalization()(x)
    x = tf.keras.layers.ReLU()(x)

    x = res_block(x, 48, kernel_size=7, stride=2)
    x = res_block(x, 48, kernel_size=5, stride=1)
    x = res_block(x, 96, kernel_size=7, stride=2)
    x = res_block(x, 96, kernel_size=5, stride=1)
    x = res_block(x, 128, kernel_size=5, stride=2)
    x = res_block(x, 160, kernel_size=3, stride=2)

    gap = tf.keras.layers.GlobalAveragePooling1D()(x)
    gmp = tf.keras.layers.GlobalMaxPooling1D()(x)
    h = tf.keras.layers.Concatenate()([gap, gmp])
    h = tf.keras.layers.Dropout(0.30)(h)
    h = tf.keras.layers.Dense(128, activation="relu")(h)
    h = tf.keras.layers.Dropout(0.20)(h)
    out = tf.keras.layers.Dense(len(PTBXL_LABELS), activation="sigmoid", name="ptbxl_probs")(h)
    return tf.keras.Model(inp, out, name="umedt_ptbxl_1d_resnet")


def main():
    t0 = time.time()
    base_dir = download_and_extract_ptbxl()
    X, Y, folds = load_dataset(base_dir)

    tr_mask = folds <= 8
    va_mask = folds == 9
    te_mask = folds == 10

    X_tr, Y_tr = X[tr_mask], Y[tr_mask]
    X_va, Y_va = X[va_mask], Y[va_mask]
    X_te, Y_te = X[te_mask], Y[te_mask]
    print(f"Split: train={len(X_tr)}, val={len(X_va)}, test={len(X_te)}")

    model = build_model()
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=1.5e-3),
        loss="binary_crossentropy",
        metrics=[tf.keras.metrics.AUC(name="auc", multi_label=True)],
    )
    model.summary()

    epochs = int(os.environ.get("PTBXL_EPOCHS", "18"))
    batch_size = int(os.environ.get("PTBXL_BATCH", "64"))

    callbacks = [
        tf.keras.callbacks.ReduceLROnPlateau(monitor="val_auc", mode="max", factor=0.5, patience=3, verbose=1),
        tf.keras.callbacks.EarlyStopping(monitor="val_auc", mode="max", patience=5, restore_best_weights=True, verbose=1),
    ]

    print(f"[4/5] Training 1D-ResNet for up to {epochs} epochs ...")
    model.fit(
        X_tr, Y_tr,
        validation_data=(X_va, Y_va),
        epochs=epochs,
        batch_size=batch_size,
        callbacks=callbacks,
        verbose=2,
    )

    preds_te = model.predict(X_te, batch_size=128, verbose=0)
    per_class_auc = {}
    valid_aucs = []
    for i, lbl in enumerate(PTBXL_LABELS):
        if len(np.unique(Y_te[:, i])) == 2:
            auc_val = float(roc_auc_score(Y_te[:, i], preds_te[:, i]))
            per_class_auc[lbl] = round(auc_val, 4)
            valid_aucs.append(auc_val)
    macro_auc = float(np.mean(valid_aucs)) if valid_aucs else 0.0
    super_aucs = [per_class_auc[k] for k in ("NORM", "MI", "STTC", "CD", "HYP") if k in per_class_auc]
    super_macro_auc = float(np.mean(super_aucs)) if super_aucs else 0.0
    print(f"Test Fold-10 Macro AUROC (28 classes): {macro_auc:.4f} | 5-Superclass AUROC: {super_macro_auc:.4f}")

    print(f"[5/5] Converting to FP16 TFLite -> {OUT_MODEL} ...")
    OUT_MODEL.parent.mkdir(parents=True, exist_ok=True)
    converter = tf.lite.TFLiteConverter.from_keras_model(model)
    converter.optimizations = [tf.lite.Optimize.DEFAULT]
    converter.target_spec.supported_types = [tf.float16]
    tflite_bytes = converter.convert()
    OUT_MODEL.write_bytes(tflite_bytes)

    # Verify TFLite interpreter input/output contract
    interp = tf.lite.Interpreter(model_content=tflite_bytes)
    interp.allocate_tensors()
    in_det = interp.get_input_details()[0]
    out_det = interp.get_output_details()[0]
    assert list(in_det["shape"]) == [1, 1000, 12], f"Unexpected input shape: {in_det['shape']}"
    assert list(out_det["shape"]) == [1, len(PTBXL_LABELS)], f"Unexpected output shape: {out_det['shape']}"

    meta = {
        "model": "umedt_ptbxl_1d_resnet_fp16",
        "dataset": "PhysioNet PTB-XL v1.0.3 (21,837 12-lead ECGs @ 100 Hz)",
        "input_shape": [1, 1000, 12],
        "output_shape": [1, len(PTBXL_LABELS)],
        "labels": PTBXL_LABELS,
        "test_fold_10_macro_auroc_28": round(macro_auc, 4),
        "test_fold_10_superclass_auroc_5": round(super_macro_auc, 4),
        "per_class_auroc": per_class_auc,
        "size_bytes": len(tflite_bytes),
        "train_seconds": round(time.time() - t0, 1),
    }
    OUT_META.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"SUCCESS! Saved {OUT_MODEL} ({len(tflite_bytes) / 1e6:.2f} MB) in {meta['train_seconds']}s")


if __name__ == "__main__":
    main()
