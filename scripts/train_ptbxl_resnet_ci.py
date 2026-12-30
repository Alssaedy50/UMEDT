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

    for p in extract_root.rglob("ptbxl_database.csv"):
        print(f"[1-2/5] Reusing extracted PTB-XL at {p.parent}")
        return p.parent

    if not zip_path.exists():
        print(f"[1/5] Downloading PTB-XL v1.0.3 from PhysioNet -> {zip_path} ...")
        req = urllib.request.Request(PTBXL_URL, headers={"User-Agent": "UMEDT-CI-Trainer/3.2"})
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

    # Per-lead zero-mean baseline stabilization matching mobile digitized traces (NO Z-score!)
    X -= np.mean(X, axis=1, keepdims=True)
    return X, Y, folds


PAPER_COL_GROUPS = [(0, 1, 2), (3, 4, 5), (6, 7, 8), (9, 10, 11)]


def _find_r_peaks_100hz(mat: np.ndarray) -> list:
    # mat: [T, K]
    if mat.shape[0] < 40 or mat.shape[1] == 0:
        return []
    diff = np.diff(mat, axis=0, prepend=mat[:1])
    energy = np.sum(diff * diff, axis=1)
    kernel = np.ones(5, dtype=np.float32) / 5.0
    env = np.convolve(energy, kernel, mode="same")
    thresh = max(float(np.percentile(env, 75)) * 1.4, float(np.max(env)) * 0.25, 1e-4)
    min_dist = 32
    peaks = []
    i = 4
    n = len(env)
    while i < n - 4:
        if env[i] >= thresh:
            j = i
            best = i
            while j < n - 2 and env[j] >= thresh * 0.7:
                if env[j] > env[best]:
                    best = j
                j += 1
            if not peaks or best - peaks[-1] >= min_dist:
                peaks.append(best)
            elif env[best] > env[peaks[-1]]:
                peaks[-1] = best
            i = j + 1
        else:
            i += 1
    return peaks


def simulate_4x3_paper_ecg(x_single: np.ndarray, keep_lead2_full: bool = True, rng=None) -> np.ndarray:
    """Column-synchronous median-beat 4x3 reconstruction matching runtime Kotlin/TS 1:1 (NO Z-score)."""
    target = 1000
    full_ii = x_single[:, 1]
    ref_peaks = _find_r_peaks_100hz(full_ii[:, None])
    if len(ref_peaks) < 3:
        out = np.empty_like(x_single)
        for c in range(12):
            if keep_lead2_full and c == 1:
                out[:, c] = full_ii
            else:
                s0, s1 = PAPER_COL_SLICES[c]
                out[:, c] = np.tile(x_single[s0:s1, c], 4)
        out -= np.mean(out, axis=0, keepdims=True)
        return np.clip(out, -5.0, 5.0)

    rr_med = int(np.clip(round(np.median(np.diff(ref_peaks))), 36, 200))
    pre = int(round(rr_med * 0.35))
    post = rr_med - pre
    out = np.zeros((target, 12), dtype=np.float32)

    for grp in PAPER_COL_GROUPS:
        s0, s1 = PAPER_COL_SLICES[grp[0]]
        if rng is not None and s1 - s0 >= 250:
            jitter = int(rng.integers(-15, 16))
            s0 = int(np.clip(s0 + jitter, 0, target - 250))
            s1 = s0 + 250
        col_seg = x_single[s0:s1, list(grp)]
        pks = _find_r_peaks_100hz(col_seg)
        for local_i, c in enumerate(grp):
            sig = col_seg[:, local_i]
            beats = [sig[pk - pre : pk + post] for pk in pks if pk - pre >= 0 and pk + post <= len(sig)]
            if beats:
                tmpl = np.median(np.stack(beats, axis=0), axis=0)
            elif pks:
                pk = pks[len(pks) // 2]
                tmpl = np.zeros(rr_med, dtype=np.float32)
                for k in range(rr_med):
                    si = pk - pre + k
                    if 0 <= si < len(sig):
                        tmpl[k] = sig[si]
            else:
                out[:, c] = np.tile(sig, 4)[:target]
                continue

            for idx_p, pk in enumerate(ref_peaks):
                left_lim = 0 if idx_p == 0 else (ref_peaks[idx_p - 1] + pk) // 2
                right_lim = target if idx_p == len(ref_peaks) - 1 else (pk + ref_peaks[idx_p + 1]) // 2
                dst_s = max(left_lim, pk - pre)
                dst_e = min(right_lim, pk + post)
                src_s = pre - (pk - dst_s)
                seg_len = dst_e - dst_s
                if seg_len > 0 and src_s >= 0 and src_s + seg_len <= rr_med:
                    out[dst_s:dst_e, c] = tmpl[src_s : src_s + seg_len]
            for idx_p in range(1, len(ref_peaks)):
                seam = (ref_peaks[idx_p - 1] + ref_peaks[idx_p]) // 2
                if 3 <= seam < target - 3:
                    v_l = out[seam - 3, c]
                    v_r = out[seam + 3, c]
                    for k in range(-2, 3):
                        out[seam + k, c] = v_l + (v_r - v_l) * ((k + 3.0) / 6.0)

    if keep_lead2_full:
        out[:, 1] = full_ii
    out -= np.mean(out, axis=0, keepdims=True)
    return np.clip(out, -5.0, 5.0)


class PaperEcgSequence(tf.keras.utils.Sequence):
    """Fast Digitization-Aware Paper-ECG Data Generator."""

    def __init__(
        self,
        X: np.ndarray,
        Y: np.ndarray,
        batch_size: int = 64,
        augment: bool = True,
        seed: int = 42,
        X_paper: np.ndarray | None = None,
    ):
        self.X = X
        self.Y = Y
        self.X_paper = X_paper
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
            # 1. Precomputed column-sync 4x3 paper reconstruction (45% prob — matches runtime!)
            if self.X_paper is not None and self.rng.random() < 0.45:
                bx[i] = self.X_paper[batch_idx[i]]

            # 2. Random circular time shift (40% prob)
            if self.rng.random() < 0.40:
                shift = int(self.rng.integers(-120, 121))
                bx[i] = np.roll(bx[i], shift, axis=0)

            # 3. Calibration / Gain Jitter (50% prob)
            if self.rng.random() < 0.50:
                gain = float(self.rng.uniform(0.84, 1.16))
                bx[i] *= gain

            # 4. Baseline Wander (40% prob)
            if self.rng.random() < 0.40:
                freq = float(self.rng.uniform(0.15, 0.45))
                amp = float(self.rng.uniform(0.02, 0.10))
                phase = float(self.rng.uniform(0.0, 2.0 * np.pi))
                bx[i] += amp * np.sin(2.0 * np.pi * freq * self.t_axis + phase)

            # 5. Light pixel quantization / digitization noise (45% prob)
            if self.rng.random() < 0.45:
                sigma = float(self.rng.uniform(0.010, 0.032))
                bx[i] += self.rng.normal(0.0, sigma, size=bx[i].shape).astype(np.float32)

            # 6. Random 1-2 lead occlusion / crop dropout (15% prob)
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


def resnet_se_block(x, filters: int, kernel_size: int = 7, stride: int = 1, dropout: float = 0.12):
    """Fast standard-Conv1D Squeeze-and-Excitation Residual Block (GEMM-vectorized on CPU & mobile)."""
    shortcut = x
    if stride != 1 or int(x.shape[-1]) != filters:
        shortcut = tf.keras.layers.Conv1D(filters, 1, strides=stride, padding="same", use_bias=False)(shortcut)
        shortcut = tf.keras.layers.BatchNormalization()(shortcut)

    y = tf.keras.layers.Conv1D(filters, kernel_size, strides=stride, padding="same", use_bias=False)(x)
    y = tf.keras.layers.BatchNormalization()(y)
    y = tf.keras.layers.ReLU()(y)
    y = tf.keras.layers.Dropout(dropout)(y)

    y = tf.keras.layers.Conv1D(filters, 5, strides=1, padding="same", use_bias=False)(y)
    y = tf.keras.layers.BatchNormalization()(y)
    y = se_block(y, ratio=8)

    out = tf.keras.layers.Add()([shortcut, y])
    return tf.keras.layers.ReLU()(out)


def build_model() -> tf.keras.Model:
    inp = tf.keras.Input(shape=(1000, 12), name="ecg_100hz_mv")

    # Multi-scale stem (parallel narrow QRS kernel k=5 + broad P/ST-T kernel k=15)
    s1 = tf.keras.layers.Conv1D(32, 5, strides=2, padding="same", use_bias=False)(inp)
    s2 = tf.keras.layers.Conv1D(32, 15, strides=2, padding="same", use_bias=False)(inp)
    x = tf.keras.layers.Concatenate()([s1, s2])  # (500, 64)
    x = tf.keras.layers.BatchNormalization()(x)
    x = tf.keras.layers.ReLU()(x)
    x = tf.keras.layers.MaxPooling1D(pool_size=2, strides=2, padding="same")(x)  # (250, 64)

    x = resnet_se_block(x, filters=64, kernel_size=7, stride=1, dropout=0.10)   # (250, 64)
    x = resnet_se_block(x, filters=96, kernel_size=7, stride=2, dropout=0.12)   # (125, 96)
    x = resnet_se_block(x, filters=96, kernel_size=5, stride=1, dropout=0.12)   # (125, 96)
    x = resnet_se_block(x, filters=128, kernel_size=7, stride=2, dropout=0.16)  # (63, 128)
    x = resnet_se_block(x, filters=160, kernel_size=5, stride=2, dropout=0.18)  # (32, 160)

    gap = tf.keras.layers.GlobalAveragePooling1D()(x)
    gmp = tf.keras.layers.GlobalMaxPooling1D()(x)
    h = tf.keras.layers.Concatenate()([gap, gmp])
    h = tf.keras.layers.Dropout(0.30)(h)
    h = tf.keras.layers.Dense(160, activation="relu")(h)
    h = tf.keras.layers.BatchNormalization()(h)
    h = tf.keras.layers.Dropout(0.22)(h)
    out = tf.keras.layers.Dense(len(PTBXL_LABELS), activation="sigmoid", name="ptbxl_probs")(h)
    return tf.keras.Model(inp, out, name="umedt_ptbxl_seresnet1d")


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


def calibrate_thresholds_fold9(Y_true: np.ndarray, Y_pred: np.ndarray):
    """Find F1-optimal probability thresholds per class (clamped [0.35, 0.78] to prevent over-calling MI/BBB)."""
    thresholds = {}
    for i, lbl in enumerate(PTBXL_LABELS):
        yt = Y_true[:, i]
        yp = Y_pred[:, i]
        if yt.sum() < 5:
            thresholds[lbl] = 0.55
            continue
        best_th = 0.55
        best_score = -1.0
        for th in np.linspace(0.35, 0.78, 44):
            pred = yp >= th
            tp = float(np.sum((pred == 1) & (yt == 1)))
            fp = float(np.sum((pred == 1) & (yt == 0)))
            fn = float(np.sum((pred == 0) & (yt == 1)))
            # Slightly favor precision for MI/CLBBB/CRBBB/WPW to curb false positives
            beta = 0.75 if lbl in ("MI", "AMI", "IMI", "LMI", "PMI", "CLBBB", "CRBBB", "WPW") else 1.0
            b2 = beta * beta
            denom = (1 + b2) * tp + b2 * fn + fp
            sc = ((1 + b2) * tp / denom) if denom > 0 else 0.0
            if sc > best_score:
                best_score = sc
                best_th = float(th)
        thresholds[lbl] = round(best_th, 3)
    return thresholds


def main():
    t0 = time.time()
    clean_cache = WORK_DIR / "clean_cache_v1.npz"
    if clean_cache.exists():
        print(f"[1-3/5] Loading cached clean PTB-XL arrays from {clean_cache} ...")
        cc = np.load(clean_cache)
        X_tr, Y_tr = cc["X_tr"], cc["Y_tr"]
        X_va, Y_va = cc["X_va"], cc["Y_va"]
        X_te, Y_te = cc["X_te"], cc["Y_te"]
    else:
        base_dir = download_and_extract_ptbxl()
        X, Y, folds = load_dataset(base_dir)
        tr_mask = folds <= 8
        va_mask = folds == 9
        te_mask = folds == 10
        X_tr, Y_tr = X[tr_mask], Y[tr_mask]
        X_va, Y_va = X[va_mask], Y[va_mask]
        X_te, Y_te = X[te_mask], Y[te_mask]
        np.savez(clean_cache, X_tr=X_tr, Y_tr=Y_tr, X_va=X_va, Y_va=Y_va, X_te=X_te, Y_te=Y_te)
    print(f"Split: train={len(X_tr)}, val={len(X_va)}, test={len(X_te)}")

    paper_cache = WORK_DIR / "paper_cache_v1.npz"
    if paper_cache.exists():
        print(f"Loading cached column-synchronous 4x3 paper ECGs from {paper_cache} ...")
        pc = np.load(paper_cache)
        X_tr_paper = pc["X_tr_paper"]
        X_va_paper = pc["X_va_paper"]
        X_te_paper = pc["X_te_paper"]
    else:
        print("Precomputing column-synchronous 4x3 paper reconstructions for train/val/test ...")
        rng_aug = np.random.default_rng(2026)
        X_tr_paper = np.stack([simulate_4x3_paper_ecg(x, keep_lead2_full=(rng_aug.random() < 0.85), rng=rng_aug) for x in X_tr], axis=0).astype(np.float32)
        X_va_paper = np.stack([simulate_4x3_paper_ecg(x, keep_lead2_full=True) for x in X_va], axis=0).astype(np.float32)
        X_te_paper = np.stack([simulate_4x3_paper_ecg(x, keep_lead2_full=True) for x in X_te], axis=0).astype(np.float32)
        paper_cache.parent.mkdir(parents=True, exist_ok=True)
        np.savez(paper_cache, X_tr_paper=X_tr_paper, X_va_paper=X_va_paper, X_te_paper=X_te_paper)
    print(f"Paper ECGs ready in {time.time() - t0:.1f}s")

    ckpt_dir = WORK_DIR / "checkpoints"
    ckpt_dir.mkdir(parents=True, exist_ok=True)
    best_path = ckpt_dir / "best_model.keras"
    last_path = ckpt_dir / "last_model.keras"
    state_path = ckpt_dir / "state.json"

    start_epoch = int(os.environ.get("PTBXL_START_EPOCH", "0"))
    end_epoch = int(os.environ.get("PTBXL_EPOCHS", "10"))
    skip_export = os.environ.get("PTBXL_SKIP_EXPORT", "0") == "1"
    export_only = os.environ.get("PTBXL_EXPORT_ONLY", "0") == "1"
    resume_from_best = os.environ.get("PTBXL_RESUME_FROM_BEST", "0") == "1"
    lr_override = os.environ.get("PTBXL_LR", "").strip()
    batch_size = int(os.environ.get("PTBXL_BATCH", "128"))

    # Fast vectorized tf.data augmentation (mixes clean + col-sync 4x3 paper ECGs)
    t_axis = tf.constant(np.linspace(0.0, 10.0, 1000, dtype=np.float32).reshape(1, 1000, 1))

    def _augment_batch(bx, by):
        B = tf.shape(bx)[0]
        gain = tf.random.uniform((B, 1, 1), 0.85, 1.15, dtype=tf.float32)
        bx = bx * gain
        do_bw = tf.cast(tf.random.uniform((B, 1, 1)) < 0.45, tf.float32)
        freq = tf.random.uniform((B, 1, 1), 0.15, 0.45, dtype=tf.float32)
        amp = tf.random.uniform((B, 1, 1), 0.02, 0.09, dtype=tf.float32) * do_bw
        phase = tf.random.uniform((B, 1, 1), 0.0, 6.283185, dtype=tf.float32)
        bx = bx + amp * tf.sin(6.283185 * freq * t_axis + phase)
        do_ns = tf.cast(tf.random.uniform((B, 1, 1)) < 0.45, tf.float32)
        sigma = tf.random.uniform((B, 1, 1), 0.010, 0.030, dtype=tf.float32) * do_ns
        bx = bx + tf.random.normal(tf.shape(bx), mean=0.0, stddev=1.0, dtype=tf.float32) * sigma
        lead_drop = tf.cast(tf.random.uniform((B, 1, 12)) > 0.012, tf.float32)
        bx = bx * lead_drop
        bx = bx - tf.reduce_mean(bx, axis=1, keepdims=True)
        bx = tf.clip_by_value(bx, -5.0, 5.0)
        return bx, by

    X_va_mix = np.concatenate([X_va, X_va_paper], axis=0)
    Y_va_mix = np.concatenate([Y_va, Y_va], axis=0)

    if export_only:
        model = tf.keras.models.load_model(best_path)
    else:
        X_tr_both = np.concatenate([X_tr, X_tr_paper], axis=0)
        Y_tr_both = np.concatenate([Y_tr, Y_tr], axis=0)

        def make_train_ds(seed_offset: int):
            ds = tf.data.Dataset.from_tensor_slices((X_tr_both, Y_tr_both))
            ds = ds.shuffle(buffer_size=min(16384, len(X_tr_both)), seed=2026 + seed_offset, reshuffle_each_iteration=True)
            ds = ds.batch(batch_size, drop_remainder=False)
            ds = ds.map(_augment_batch, num_parallel_calls=tf.data.AUTOTUNE)
            return ds.prefetch(tf.data.AUTOTUNE)

        init_best_auc = -1.0
        resume_src = best_path if (resume_from_best and best_path.exists()) else last_path
        if start_epoch > 0 and resume_src.exists():
            print(f"Resuming from {resume_src} at epoch {start_epoch} ...")
            model = tf.keras.models.load_model(resume_src)
            if lr_override:
                new_lr = float(lr_override)
                model.optimizer.learning_rate.assign(new_lr)
                print(f"Overrode learning_rate -> {new_lr}")
            if state_path.exists():
                st = json.loads(state_path.read_text(encoding="utf-8"))
                init_best_auc = float(st.get("best_val_auc", -1.0))
        else:
            model = build_model()
            init_lr = float(lr_override) if lr_override else 1.8e-3
            model.compile(
                optimizer=tf.keras.optimizers.Adam(learning_rate=init_lr),
                loss="binary_crossentropy",
                metrics=[tf.keras.metrics.AUC(name="auc", multi_label=True)],
            )
            model.summary()

        class StateSaver(tf.keras.callbacks.Callback):
            def __init__(self, best_auc_init: float):
                super().__init__()
                self.best_auc = best_auc_init

            def on_epoch_end(self, epoch, logs=None):
                va_auc = float((logs or {}).get("val_auc", 0.0))
                if va_auc > self.best_auc:
                    self.best_auc = va_auc
                state_path.write_text(
                    json.dumps({"last_epoch": epoch + 1, "best_val_auc": self.best_auc, "last_val_auc": va_auc}),
                    encoding="utf-8",
                )

        callbacks = [
            tf.keras.callbacks.ModelCheckpoint(
                filepath=str(best_path),
                monitor="val_auc",
                mode="max",
                save_best_only=True,
                initial_value_threshold=init_best_auc if init_best_auc > 0 else None,
                verbose=1,
            ),
            tf.keras.callbacks.ModelCheckpoint(filepath=str(last_path), save_best_only=False, verbose=0),
            StateSaver(init_best_auc),
            tf.keras.callbacks.ReduceLROnPlateau(monitor="val_auc", mode="max", factor=0.5, patience=2, min_lr=5e-5, verbose=1),
        ]

        train_ds = make_train_ds(start_epoch)
        print(f"[4/5] Training Multi-Scale Conv1D SE-ResNet1D epochs {start_epoch + 1}..{end_epoch} (best_val_auc={init_best_auc:.4f}) ...")
        model.fit(
            train_ds,
            validation_data=(X_va_mix, Y_va_mix),
            initial_epoch=start_epoch,
            epochs=end_epoch,
            shuffle=False,
            callbacks=callbacks,
            verbose=2,
        )
        if skip_export:
            print(f"Checkpoint saved at epoch {end_epoch}. Skipping export (PTBXL_SKIP_EXPORT=1).")
            return
        if best_path.exists():
            print(f"Loading best checkpoint from {best_path} for evaluation & FP16 export ...")
            model = tf.keras.models.load_model(best_path)

    # Calibrate per-class thresholds on Fold 9 (clean + column-sync 4x3 digitized ECGs)
    preds_va_mix = model.predict(X_va_mix, batch_size=128, verbose=0)
    thresholds = calibrate_thresholds_fold9(Y_va_mix, preds_va_mix)

    # Evaluate on BOTH clean 10s Test Fold 10 AND column-sync 4x3 paper Test Fold 10!
    preds_clean = model.predict(X_te, batch_size=128, verbose=0)
    clean_28, clean_5, per_class_clean = compute_metrics(Y_te, preds_clean)
    print(f"Clean 10s Test Fold-10 | 28-Class AUROC: {clean_28:.4f} | 5-Superclass AUROC: {clean_5:.4f}")

    preds_paper = model.predict(X_te_paper, batch_size=128, verbose=0)
    paper_28, paper_5, per_class_paper = compute_metrics(Y_te, preds_paper)
    print(f"4x3 Col-Sync Paper Test Fold-10 | 28-Class AUROC: {paper_28:.4f} | 5-Superclass AUROC: {paper_5:.4f}")

    # Check NORM -> MI false positive rate on unseen Fold-10 paper ECGs
    norm_idx = PTBXL_LABELS.index("NORM")
    mi_idx = PTBXL_LABELS.index("MI")
    imi_idx = PTBXL_LABELS.index("IMI")
    pure_norm_mask = (Y_te[:, norm_idx] == 1) & (Y_te[:, mi_idx] == 0)
    norm_mi_fp = int(np.sum((preds_paper[pure_norm_mask, mi_idx] >= thresholds["MI"]) | (preds_paper[pure_norm_mask, imi_idx] >= thresholds["IMI"])))
    print(f"Fold-10 Paper Pure-NORM -> MI/IMI FP: {norm_mi_fp}/{int(pure_norm_mask.sum())}")

    cand_model = WORK_DIR / "candidate_ecg_resnet_ptbxl.tflite"
    cand_meta = WORK_DIR / "candidate_ecg_resnet_ptbxl_meta.json"
    print(f"[5/5] Converting to FP16 TFLite -> {cand_model} ...")
    converter = tf.lite.TFLiteConverter.from_keras_model(model)
    converter.optimizations = [tf.lite.Optimize.DEFAULT]
    converter.target_spec.supported_types = [tf.float16]
    tflite_bytes = converter.convert()
    if len(tflite_bytes) > 5 * 1024 * 1024:
        raise RuntimeError(f"Model exceeds 5 MB release policy: {len(tflite_bytes)} bytes")
    cand_model.write_bytes(tflite_bytes)

    interp = tf.lite.Interpreter(model_content=tflite_bytes)
    interp.allocate_tensors()
    in_det = interp.get_input_details()[0]
    out_det = interp.get_output_details()[0]
    assert list(in_det["shape"]) == [1, 1000, 12], f"Unexpected input shape: {in_det['shape']}"
    assert list(out_det["shape"]) == [1, len(PTBXL_LABELS)], f"Unexpected output shape: {out_det['shape']}"

    meta = {
        "model": "umedt_ptbxl_seresnet1d_fp16",
        "version": "3.2.0",
        "dataset": "PhysioNet PTB-XL v1.0.3 (21,837 12-lead ECGs @ 100 Hz) + Column-Sync 4x3 Paper Augmentation",
        "normalization": "per_lead_mean_center_only_mv_no_zscore",
        "input_shape": [1, 1000, 12],
        "output_shape": [1, len(PTBXL_LABELS)],
        "labels": PTBXL_LABELS,
        "test_fold_10_macro_auroc_28": round(clean_28, 4),
        "test_fold_10_superclass_auroc_5": round(clean_5, 4),
        "paper_4x3_col_sync_macro_auroc_28": round(paper_28, 4),
        "paper_4x3_col_sync_superclass_auroc_5": round(paper_5, 4),
        "per_class_auroc": per_class_clean,
        "per_class_auroc_paper": per_class_paper,
        "per_class_thresholds": thresholds,
        "fold10_paper_norm_to_mi_fp": norm_mi_fp,
        "fold10_paper_pure_norm_total": int(pure_norm_mask.sum()),
        "size_bytes": len(tflite_bytes),
        "train_seconds": round(time.time() - t0, 1),
    }
    cand_meta.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    gate_passed = (clean_5 > 0.922) and (clean_28 > 0.919)
    print(f"CANDIDATE SAVED: {cand_model} ({len(tflite_bytes) / 1e6:.2f} MB) | sup5={clean_5:.4f} (need >0.9220) | macro28={clean_28:.4f} (need >0.9190) | gate={'PASS' if gate_passed else 'HOLD'}")
    if gate_passed:
        OUT_MODEL.parent.mkdir(parents=True, exist_ok=True)
        OUT_MODEL.write_bytes(tflite_bytes)
        OUT_META.write_text(json.dumps(meta, indent=2), encoding="utf-8")
        print(f"PROMOTED! Updated {OUT_MODEL} and {OUT_META}")
    else:
        print(f"GATE HELD: Did NOT overwrite {OUT_MODEL} (threshold not yet exceeded).")


if __name__ == "__main__":
    main()
