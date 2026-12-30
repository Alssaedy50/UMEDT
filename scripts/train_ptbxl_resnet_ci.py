#!/usr/bin/env python3
"""
UMEDT v3.1.0 — Upgraded Real-Patient PTB-XL Multi-Scale InceptionTime + SE-ResNet1D (TFLite FP16).

Upgrades over v3.0.0 (478 KB baseline):
  1. Multi-Scale InceptionTime + Squeeze-and-Excitation (SE-ResNet1D) architecture:
     - Parallel multi-scale temporal kernels (k=5, 11, 21, 39) capture both rapid P/Delta/QRS
       notches and broad ST-T/QT morphology simultaneously.
     - Squeeze-and-Excitation (SE) channel attention dynamically weights diagnostic leads/features.
     - Pure TFLite builtin ops (zero Flex/Select-TF ops) -> ~1.5–3.0 MB FP16 model.
  2. Digitization-Aware Paper-ECG Augmentation (matches photographed 4x3 ECG sheets 1:1!):
     - 4x3 Paper-Layout 2.5s Tiling (cols 0..3 -> 250-sample segments tiled to 1000, Lead II full 10s)
     - Baseline wander simulation, amplitude/gain jitter, light pixel quantization noise,
       and random 1–2 lead dropout.
  3. Dual Evaluation on Unseen Test Fold 10:
     - Standard Clean 10s PhysioNet Benchmark AUROC
     - Simulated 4x3 Photographed Paper Sheet (2.5s tiled) AUROC

Contract (1:1 with EcgResNetTfliteEngine.kt):
  - Input:  [1, 1000, 12] float32 in mV @ 100 Hz (leads I, II, III, aVR, aVL, aVF, V1..V6)
  - Output: [1, 28] float32 multi-label sigmoid probabilities (PTBXL_LABELS)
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

# Standard 4x3 ECG paper column time-slices (2.5s = 250 samples each)
# Lead order: 0:I, 1:II, 2:III, 3:aVR, 4:aVL, 5:aVF, 6:V1, 7:V2, 8:V3, 9:V4, 10:V5, 11:V6
PAPER_COL_SLICES = [
    (0, 250), (0, 250), (0, 250),         # Col 0: I, II, III (Lead II often full 10s rhythm strip)
    (250, 500), (250, 500), (250, 500),   # Col 1: aVR, aVL, aVF
    (500, 750), (500, 750), (500, 750),   # Col 2: V1, V2, V3
    (750, 1000), (750, 1000), (750, 1000) # Col 3: V4, V5, V6
]


def download_and_extract_ptbxl() -> Path:
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    zip_path = WORK_DIR / "ptbxl.zip"
    extract_root = WORK_DIR / "extracted"

    if not zip_path.exists():
        print(f"[1/5] Downloading PTB-XL v1.0.3 from PhysioNet -> {zip_path} ...")
        req = urllib.request.Request(PTBXL_URL, headers={"User-Agent": "UMEDT-CI-Trainer/3.1"})
        with urllib.request.urlopen(req, timeout=300) as resp, open(zip_path, "wb") as f:
            while True:
                chunk = resp.read(1024 * 1024)
                if not chunk:
                    break
                f.write(chunk)
        print(f"Downloaded {zip_path.stat().st_size / 1e6:.1f} MB")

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


def simulate_4x3_paper_ecg(x_single: np.ndarray, keep_lead2_full: bool = True) -> np.ndarray:
    """Simulates exact 4x3 ECG paper digitization (2.5s per lead tiled to 10s, Lead II full 10s)."""
    out = np.empty_like(x_single)
    for c in range(12):
        if keep_lead2_full and c == 1:
            out[:, c] = x_single[:, c]
        else:
            s0, s1 = PAPER_COL_SLICES[c]
            seg = x_single[s0:s1, c]
            out[:, c] = np.tile(seg, 4)
    return out


class PaperEcgSequence(tf.keras.utils.Sequence):
    """Fast Digitization-Aware Paper-ECG Data Generator."""

    def __init__(self, X: np.ndarray, Y: np.ndarray, batch_size: int = 64, augment: bool = True, seed: int = 42):
        self.X = X
        self.Y = Y
        self.batch_size = batch_size
        self.augment = augment
        self.rng = np.random.default_rng(seed)
        self.indices = np.arange(len(X))
        self.t_axis = np.linspace(0.0, 10.0, 1000, dtype=np.float32)[:, None]
        if self.augment:
            self.rng.shuffle(self.indices)

    def __len__(self):
        return int(np.ceil(len(self.X) / self.batch_size))

    def on_epoch_end(self):
        if self.augment:
            self.rng.shuffle(self.indices)

    def __getitem__(self, idx):
        batch_idx = self.indices[idx * self.batch_size : (idx + 1) * self.batch_size]
        bx = self.X[batch_idx].copy()
        by = self.Y[batch_idx]
        if not self.augment:
            return bx, by

        B = len(bx)
        for i in range(B):
            # 1. 4x3 Paper-Layout 2.5s Tiling (35% prob) — matches mobile 4x3 paper scan!
            if self.rng.random() < 0.35:
                bx[i] = simulate_4x3_paper_ecg(bx[i], keep_lead2_full=(self.rng.random() < 0.80))

            # 2. Random circular time shift (40% prob)
            if self.rng.random() < 0.40:
                shift = int(self.rng.integers(-120, 121))
                bx[i] = np.roll(bx[i], shift, axis=0)

            # 3. Calibration / Gain Jitter (50% prob)
            if self.rng.random() < 0.50:
                gain = float(self.rng.uniform(0.84, 1.16))
                bx[i] *= gain

            # 4. Baseline Wander (35% prob)
            if self.rng.random() < 0.35:
                freq = float(self.rng.uniform(0.15, 0.45))
                amp = float(self.rng.uniform(0.02, 0.10))
                phase = float(self.rng.uniform(0.0, 2.0 * np.pi))
                bx[i] += amp * np.sin(2.0 * np.pi * freq * self.t_axis + phase)

            # 5. Light pixel quantization / digitization noise (40% prob)
            if self.rng.random() < 0.40:
                sigma = float(self.rng.uniform(0.008, 0.025))
                bx[i] += self.rng.normal(0.0, sigma, size=bx[i].shape).astype(np.float32)

            # 6. Random 1-lead occlusion / crop dropout (15% prob)
            if self.rng.random() < 0.15:
                drop_c = int(self.rng.integers(0, 12))
                bx[i, :, drop_c] = 0.0

        bx -= np.mean(bx, axis=1, keepdims=True)
        return np.clip(bx, -5.0, 5.0), by


def se_block(x, ratio: int = 8):
    """Squeeze-and-Excitation channel attention (100% pure TFLite builtin ops)."""
    ch = int(x.shape[-1])
    se = tf.keras.layers.GlobalAveragePooling1D()(x)
    se = tf.keras.layers.Dense(max(16, ch // ratio), activation="relu")(se)
    se = tf.keras.layers.Dense(ch, activation="sigmoid")(se)
    se = tf.keras.layers.Reshape((1, ch))(se)
    return tf.keras.layers.Multiply()([x, se])


def inception_se_block(x, branch_filters: int, stride: int = 1, dropout: float = 0.15):
    """Multi-scale InceptionTime + Squeeze-and-Excitation Residual Block."""
    out_ch = branch_filters * 4
    shortcut = x
    if stride != 1 or int(x.shape[-1]) != out_ch:
        shortcut = tf.keras.layers.Conv1D(out_ch, 1, strides=stride, padding="same", use_bias=False)(shortcut)
        shortcut = tf.keras.layers.BatchNormalization()(shortcut)

    # Bottleneck keeps CPU training & mobile inference blazing fast while increasing depth
    bn_in = tf.keras.layers.Conv1D(branch_filters, 1, strides=1, padding="same", use_bias=False)(x)
    bn_in = tf.keras.layers.BatchNormalization()(bn_in)
    bn_in = tf.keras.layers.ReLU()(bn_in)

    b1 = tf.keras.layers.SeparableConv1D(branch_filters, 5, strides=stride, padding="same", use_bias=False)(bn_in)
    b2 = tf.keras.layers.SeparableConv1D(branch_filters, 11, strides=stride, padding="same", use_bias=False)(bn_in)
    b3 = tf.keras.layers.SeparableConv1D(branch_filters, 21, strides=stride, padding="same", use_bias=False)(bn_in)
    b4 = tf.keras.layers.SeparableConv1D(branch_filters, 39, strides=stride, padding="same", use_bias=False)(bn_in)

    y = tf.keras.layers.Concatenate()([b1, b2, b3, b4])
    y = tf.keras.layers.BatchNormalization()(y)
    y = tf.keras.layers.ReLU()(y)
    y = tf.keras.layers.Dropout(dropout)(y)

    # Second refinement conv + SE attention
    y = tf.keras.layers.SeparableConv1D(out_ch, 5, strides=1, padding="same", use_bias=False)(y)
    y = tf.keras.layers.BatchNormalization()(y)
    y = se_block(y, ratio=8)

    out = tf.keras.layers.Add()([shortcut, y])
    return tf.keras.layers.ReLU()(out)


def build_model() -> tf.keras.Model:
    inp = tf.keras.Input(shape=(1000, 12), name="ecg_100hz_mv")

    # Multi-scale stem (fast QRS edges + P-wave context)
    s1 = tf.keras.layers.Conv1D(32, 7, strides=2, padding="same", use_bias=False)(inp)
    s2 = tf.keras.layers.Conv1D(32, 15, strides=2, padding="same", use_bias=False)(inp)
    x = tf.keras.layers.Concatenate()([s1, s2])
    x = tf.keras.layers.BatchNormalization()(x)
    x = tf.keras.layers.ReLU()(x)

    # 5 Multi-Scale InceptionTime + SE-ResNet1D Stages (1000 -> 500 -> 250 -> 125 -> 63 -> 32)
    x = inception_se_block(x, branch_filters=32, stride=2, dropout=0.12)  # 128 ch
    x = inception_se_block(x, branch_filters=32, stride=1, dropout=0.12)  # 128 ch
    x = inception_se_block(x, branch_filters=48, stride=2, dropout=0.15)  # 192 ch
    x = inception_se_block(x, branch_filters=48, stride=1, dropout=0.15)  # 192 ch
    x = inception_se_block(x, branch_filters=64, stride=2, dropout=0.20)  # 256 ch
    x = inception_se_block(x, branch_filters=64, stride=2, dropout=0.20)  # 256 ch

    gap = tf.keras.layers.GlobalAveragePooling1D()(x)
    gmp = tf.keras.layers.GlobalMaxPooling1D()(x)
    h = tf.keras.layers.Concatenate()([gap, gmp])
    h = tf.keras.layers.Dropout(0.35)(h)
    h = tf.keras.layers.Dense(192, activation="relu")(h)
    h = tf.keras.layers.BatchNormalization()(h)
    h = tf.keras.layers.Dropout(0.25)(h)
    out = tf.keras.layers.Dense(len(PTBXL_LABELS), activation="sigmoid", name="ptbxl_probs")(h)
    return tf.keras.Model(inp, out, name="umedt_ptbxl_inception_seresnet1d")


def compute_metrics(Y_true: np.ndarray, Y_pred: np.ndarray):
    per_class = {}
    valid = []
    for i, lbl in enumerate(PTBXL_LABELS):
        if len(np.unique(Y_true[:, i])) == 2:
            val = float(roc_auc_score(Y_true[:, i], Y_pred[:, i]))
            per_class[lbl] = round(val, 4)
            valid.append(val)
    macro_28 = float(np.mean(valid)) if valid else 0.0
    sup_vals = [per_class[k] for k in ("NORM", "MI", "STTC", "CD", "HYP") if k in per_class]
    macro_5 = float(np.mean(sup_vals)) if sup_vals else 0.0
    return macro_28, macro_5, per_class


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

    epochs = int(os.environ.get("PTBXL_EPOCHS", "22"))
    batch_size = int(os.environ.get("PTBXL_BATCH", "64"))

    train_seq = PaperEcgSequence(X_tr, Y_tr, batch_size=batch_size, augment=True, seed=2026)

    model = build_model()
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=1.8e-3),
        loss="binary_crossentropy",
        metrics=[tf.keras.metrics.AUC(name="auc", multi_label=True)],
    )
    model.summary()

    callbacks = [
        tf.keras.callbacks.ReduceLROnPlateau(monitor="val_auc", mode="max", factor=0.5, patience=3, min_lr=1e-5, verbose=1),
        tf.keras.callbacks.EarlyStopping(monitor="val_auc", mode="max", patience=6, restore_best_weights=True, verbose=1),
    ]

    print(f"[4/5] Training InceptionTime + SE-ResNet1D (Paper-ECG Augmented) for up to {epochs} epochs ...")
    model.fit(
        train_seq,
        validation_data=(X_va, Y_va),
        epochs=epochs,
        callbacks=callbacks,
        verbose=2,
    )

    # Evaluate on BOTH clean 10s Test Fold 10 AND simulated 4x3 paper 2.5s Test Fold 10!
    preds_clean = model.predict(X_te, batch_size=128, verbose=0)
    clean_28, clean_5, per_class_clean = compute_metrics(Y_te, preds_clean)
    print(f"Clean 10s Test Fold-10 | 28-Class AUROC: {clean_28:.4f} | 5-Superclass AUROC: {clean_5:.4f}")

    X_te_paper = np.stack([simulate_4x3_paper_ecg(x, keep_lead2_full=True) for x in X_te], axis=0)
    preds_paper = model.predict(X_te_paper, batch_size=128, verbose=0)
    paper_28, paper_5, _ = compute_metrics(Y_te, preds_paper)
    print(f"4x3 Paper 2.5s Test Fold-10 | 28-Class AUROC: {paper_28:.4f} | 5-Superclass AUROC: {paper_5:.4f}")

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
        "model": "umedt_ptbxl_inception_seresnet1d_fp16",
        "version": "3.1.0",
        "dataset": "PhysioNet PTB-XL v1.0.3 (21,837 12-lead ECGs @ 100 Hz) + 4x3 Paper-ECG Augmentation",
        "input_shape": [1, 1000, 12],
        "output_shape": [1, len(PTBXL_LABELS)],
        "labels": PTBXL_LABELS,
        "test_fold_10_macro_auroc_28": round(clean_28, 4),
        "test_fold_10_superclass_auroc_5": round(clean_5, 4),
        "paper_4x3_2p5s_macro_auroc_28": round(paper_28, 4),
        "paper_4x3_2p5s_superclass_auroc_5": round(paper_5, 4),
        "per_class_auroc": per_class_clean,
        "size_bytes": len(tflite_bytes),
        "train_seconds": round(time.time() - t0, 1),
    }
    OUT_META.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"SUCCESS! Saved {OUT_MODEL} ({len(tflite_bytes) / 1e6:.2f} MB) in {meta['train_seconds']}s")


if __name__ == "__main__":
    main()
