import json
import math
import numpy as np

np.random.seed(2026)

# ============================================================================
# HEAD A: 24-CLASS SINGLE-LEAD NEURAL CLASSIFIER (26 -> 64 -> 48 -> 24)
# Covers ALL 24 canonical UMEDT EcgConditionId classes!
# ============================================================================
SINGLE_CLASSES = [
    "nsr",
    "sinus_tachy",
    "sinus_brady",
    "sinus_arrhythmia",
    "afib",
    "aflutter",
    "svt",
    "pac",
    "vtach",
    "vfib",
    "torsades",
    "pvc",
    "av_block_1",
    "av_block_2_mobitz1",
    "av_block_2_mobitz2",
    "av_block_3",
    "rbbb",
    "lbbb",
    "wpw",
    "stemi_anterior",
    "stemi_inferior",
    "pericarditis",
    "hyperkalemia",
    "hypokalemia",
]
N_SINGLE_FEAT = 26
N_SINGLE_CLS = len(SINGLE_CLASSES)

def u(lo, hi, n):
    return np.random.uniform(lo, hi, n)

def gen_single_class(cls_idx, n=1200):
    X = np.zeros((n, N_SINGLE_FEAT), dtype=np.float32)
    c = SINGLE_CLASSES[cls_idx]
    # Defaults (NSR baseline)
    X[:, 0] = u(60, 98, n) / 200.0        # hr / 200
    X[:, 1] = u(1, 8.5, n) / 50.0         # rr_cv / 50
    X[:, 2] = u(0.68, 1.0, n)             # p_ratio
    X[:, 3] = u(122, 196, n) / 300.0      # pr_ms / 300
    X[:, 4] = u(55, 100, n) / 200.0       # qrs_ms / 200
    X[:, 5] = u(335, 440, n) / 600.0      # qtc_f / 600
    X[:, 6] = u(-0.4, 0.7, n) / 5.0       # st_mm / 5
    X[:, 7] = 0.0                         # st_convex
    X[:, 8] = u(0.15, 0.45, n)            # t_to_r_ratio
    X[:, 9] = u(0.0, 0.22, n)             # flutter_score
    X[:, 10] = u(0.48, 0.84, n)           # flat_baseline_frac
    X[:, 11] = u(3.6, 7.2, n) / 8.0       # crest_factor / 8
    X[:, 12] = u(1.0, 1.48, n) / 5.0      # spindle_ratio / 5
    X[:, 13] = u(0.8, 2.0, n) / 10.0      # zcr_hz / 10
    X[:, 14] = u(0.10, 0.30, n)           # band_2_4_ratio
    X[:, 15] = u(0.05, 0.22, n)           # band_4_6_ratio
    X[:, 16] = u(0.35, 0.60, n)           # spectral_entropy
    X[:, 17] = u(0.0, 0.12, n)            # v1_deep_neg
    X[:, 18] = 0.0                        # has_terminal_r_prime
    X[:, 19] = (np.random.rand(n) < 0.4).astype(np.float32) # is_inferior
    X[:, 20] = u(1.0, 1.18, n) / 2.5      # max_rr_ratio (maxRr / medRr) / 2.5
    X[:, 21] = u(2, 14, n) / 60.0         # pr_var_ms / 60
    X[:, 22] = 0.0                        # pvc_flag (0..1)
    X[:, 23] = 0.0                        # pac_flag (0..1)
    X[:, 24] = 0.0                        # st_concave_flag (0..1)
    X[:, 25] = u(0.0, 0.15, n)            # t_neg_norm (|min(0, tAmp)| / 5)

    if c == "nsr":
        pass
    elif c == "sinus_tachy":
        X[:, 0] = u(104, 162, n) / 200.0
        X[:, 2] = u(0.56, 1.0, n)
        X[:, 4] = u(55, 98, n) / 200.0
        X[:, 10] = u(0.32, 0.68, n)
        X[:, 11] = u(3.2, 6.5, n) / 8.0
    elif c == "sinus_brady":
        X[:, 0] = u(34, 57, n) / 200.0
        X[:, 2] = u(0.62, 1.0, n)
        X[:, 10] = u(0.58, 0.88, n)
    elif c == "sinus_arrhythmia":
        X[:, 0] = u(55, 95, n) / 200.0
        X[:, 1] = u(12.5, 28, n) / 50.0
        X[:, 2] = u(0.70, 1.0, n)
        X[:, 21] = u(3, 18, n) / 60.0
    elif c == "afib":
        X[:, 0] = u(65, 165, n) / 200.0
        X[:, 1] = u(14, 48, n) / 50.0
        X[:, 2] = u(0.0, 0.36, n)
        X[:, 3] = 0.0
        X[:, 9] = u(0.0, 0.32, n)
        X[:, 16] = u(0.60, 0.88, n)
    elif c == "aflutter":
        rates = np.random.choice([75, 100, 150], size=n) + u(-8, 8, n)
        X[:, 0] = rates / 200.0
        X[:, 1] = u(1, 14, n) / 50.0
        X[:, 2] = u(0.0, 0.62, n)
        X[:, 3] = u(0, 112, n) / 300.0
        X[:, 9] = u(0.46, 0.96, n)
        X[:, 10] = u(0.14, 0.48, n)
        X[:, 15] = u(0.42, 0.85, n)
    elif c == "svt":
        X[:, 0] = u(148, 225, n) / 200.0
        X[:, 1] = u(0.5, 6.0, n) / 50.0
        X[:, 2] = u(0.0, 0.36, n)
        X[:, 3] = 0.0
        X[:, 4] = u(55, 98, n) / 200.0
        X[:, 9] = u(0.0, 0.32, n)
        X[:, 10] = u(0.28, 0.58, n)
        X[:, 11] = u(3.3, 6.5, n) / 8.0
    elif c == "pac":
        X[:, 0] = u(62, 108, n) / 200.0
        X[:, 1] = u(10, 26, n) / 50.0
        X[:, 23] = u(0.65, 1.0, n)
    elif c == "vtach":
        X[:, 0] = u(138, 225, n) / 200.0
        X[:, 1] = u(1, 14, n) / 50.0
        X[:, 2] = u(0.0, 0.80, n)
        X[:, 3] = u(0, 150, n) / 300.0
        X[:, 4] = u(108, 195, n) / 200.0
        X[:, 6] = u(-5.0, 5.5, n) / 5.0
        X[:, 7] = (np.random.rand(n) < 0.5).astype(np.float32)
        X[:, 10] = u(0.02, 0.28, n)
        X[:, 11] = u(1.5, 3.2, n) / 8.0
        X[:, 12] = u(1.0, 1.55, n) / 5.0
        X[:, 13] = u(2.2, 4.2, n) / 10.0
        X[:, 14] = u(0.45, 0.88, n)
        X[:, 16] = u(0.20, 0.50, n)
    elif c == "vfib":
        X[:, 0] = 0.0
        X[:, 1] = u(25, 50, n) / 50.0
        X[:, 2] = 0.0
        X[:, 3] = 0.0
        X[:, 4] = u(120, 220, n) / 200.0
        X[:, 10] = u(0.04, 0.26, n)
        X[:, 11] = u(1.4, 2.8, n) / 8.0
        X[:, 12] = u(1.0, 1.72, n) / 5.0
        X[:, 13] = u(3.5, 8.8, n) / 10.0
        X[:, 14] = u(0.25, 0.65, n)
        X[:, 16] = u(0.68, 0.96, n)
    elif c == "torsades":
        X[:, 0] = 0.0
        X[:, 1] = u(20, 50, n) / 50.0
        X[:, 2] = 0.0
        X[:, 3] = 0.0
        X[:, 4] = u(140, 220, n) / 200.0
        X[:, 10] = u(0.04, 0.25, n)
        X[:, 11] = u(1.5, 3.0, n) / 8.0
        X[:, 12] = u(1.82, 5.2, n) / 5.0
        X[:, 13] = u(2.3, 6.0, n) / 10.0
        X[:, 14] = u(0.42, 0.85, n)
        X[:, 16] = u(0.42, 0.72, n)
    elif c == "pvc":
        X[:, 0] = u(58, 105, n) / 200.0
        X[:, 1] = u(11, 32, n) / 50.0
        X[:, 22] = u(0.65, 1.0, n)
    elif c == "av_block_1":
        X[:, 0] = u(55, 95, n) / 200.0
        X[:, 2] = u(0.65, 1.0, n)
        X[:, 3] = u(212, 325, n) / 300.0
        X[:, 21] = u(2, 16, n) / 60.0
    elif c == "av_block_2_mobitz1":
        X[:, 0] = u(45, 82, n) / 200.0
        X[:, 1] = u(14, 34, n) / 50.0
        X[:, 2] = u(0.55, 0.95, n)
        X[:, 3] = u(170, 280, n) / 300.0
        X[:, 20] = u(1.45, 2.1, n) / 2.5
        X[:, 21] = u(30, 65, n) / 60.0 # Progressive PR lengthening!
    elif c == "av_block_2_mobitz2":
        X[:, 0] = u(38, 72, n) / 200.0
        X[:, 1] = u(18, 40, n) / 50.0
        X[:, 2] = u(0.55, 0.95, n)
        X[:, 3] = u(135, 210, n) / 300.0
        X[:, 20] = u(1.78, 2.4, n) / 2.5 # Sudden dropped beat (2x R-R)!
        X[:, 21] = u(2, 15, n) / 60.0 # Constant PR!
    elif c == "av_block_3":
        X[:, 0] = u(24, 44, n) / 200.0
        X[:, 1] = u(1, 8, n) / 50.0
        X[:, 2] = u(0.25, 0.78, n)
        X[:, 3] = 0.0
        X[:, 4] = u(95, 165, n) / 200.0
        X[:, 10] = u(0.62, 0.90, n)
        X[:, 21] = u(36, 75, n) / 60.0
    elif c == "rbbb":
        X[:, 0] = u(58, 115, n) / 200.0
        X[:, 4] = u(122, 175, n) / 200.0
        X[:, 10] = u(0.35, 0.72, n)
        X[:, 17] = 0.0
        X[:, 18] = 1.0
    elif c == "lbbb":
        X[:, 0] = u(58, 115, n) / 200.0
        X[:, 4] = u(122, 180, n) / 200.0
        X[:, 6] = u(0.5, 5.5, n) / 5.0
        X[:, 10] = u(0.35, 0.72, n)
        X[:, 17] = u(0.65, 1.0, n)
        X[:, 18] = 0.0
    elif c == "wpw":
        X[:, 0] = u(62, 125, n) / 200.0
        X[:, 2] = u(0.65, 1.0, n)
        X[:, 3] = u(75, 114, n) / 300.0  # Short PR < 120 ms!
        X[:, 4] = u(110, 148, n) / 200.0 # Wide QRS with delta wave!
    elif c == "stemi_anterior":
        X[:, 0] = u(62, 125, n) / 200.0
        X[:, 4] = u(60, 108, n) / 200.0
        X[:, 6] = u(2.0, 7.5, n) / 5.0
        X[:, 7] = (np.random.rand(n) < 0.88).astype(np.float32)
        X[:, 10] = u(0.32, 0.70, n)
        X[:, 19] = 0.0
    elif c == "stemi_inferior":
        X[:, 0] = u(55, 115, n) / 200.0
        X[:, 4] = u(60, 108, n) / 200.0
        X[:, 6] = u(1.6, 6.5, n) / 5.0
        X[:, 7] = (np.random.rand(n) < 0.82).astype(np.float32)
        X[:, 10] = u(0.32, 0.70, n)
        X[:, 19] = 1.0
    elif c == "pericarditis":
        X[:, 0] = u(75, 122, n) / 200.0
        X[:, 4] = u(60, 100, n) / 200.0
        X[:, 6] = u(1.2, 2.8, n) / 5.0
        X[:, 7] = 0.0
        X[:, 24] = 1.0 # Concave saddle-shaped ST elevation!
    elif c == "hyperkalemia":
        X[:, 0] = u(55, 105, n) / 200.0
        X[:, 4] = u(65, 115, n) / 200.0
        X[:, 8] = u(0.68, 1.38, n)
        X[:, 6] = u(-0.4, 0.8, n) / 5.0
    elif c == "hypokalemia":
        X[:, 0] = u(55, 105, n) / 200.0
        X[:, 4] = u(60, 105, n) / 200.0
        X[:, 6] = u(-3.2, -1.0, n) / 5.0 # ST depression!
        X[:, 5] = u(450, 560, n) / 600.0 # Prolonged QU/QTc!
        X[:, 25] = u(0.20, 0.85, n)      # Flat/inverted T!

    X += np.random.normal(0, 0.02, X.shape).astype(np.float32)
    return X, np.full(n, cls_idx, dtype=np.int64)

Xs, ys = [], []
for idx in range(N_SINGLE_CLS):
    xi, yi = gen_single_class(idx, 1200)
    Xs.append(xi); ys.append(yi)
X_all = np.vstack(Xs); y_all = np.concatenate(ys)
perm = np.random.permutation(len(y_all))
X_all, y_all = X_all[perm], y_all[perm]
split = int(len(y_all) * 0.85)
X_tr, y_tr, X_va, y_va = X_all[:split], y_all[:split], X_all[split:], y_all[split:]

def train_softmax_mlp(X_tr, y_tr, X_va, y_va, n_in, h1, h2, n_out, epochs=30, lr=0.004):
    W1 = np.random.randn(n_in, h1).astype(np.float32) * math.sqrt(2.0 / n_in)
    b1 = np.zeros(h1, dtype=np.float32)
    W2 = np.random.randn(h1, h2).astype(np.float32) * math.sqrt(2.0 / h1)
    b2 = np.zeros(h2, dtype=np.float32)
    W3 = np.random.randn(h2, n_out).astype(np.float32) * math.sqrt(2.0 / h2)
    b3 = np.zeros(n_out, dtype=np.float32)
    params = [W1, b1, W2, b2, W3, b3]
    m_a = [np.zeros_like(p) for p in params]
    v_a = [np.zeros_like(p) for p in params]
    step = 0
    for _ in range(epochs):
        pi = np.random.permutation(len(y_tr))
        for i in range(0, len(y_tr), 256):
            step += 1
            idx = pi[i:i+256]
            xb, yb = X_tr[idx], y_tr[idx]
            z1 = xb @ W1 + b1; a1 = np.maximum(0, z1)
            z2 = a1 @ W2 + b2; a2 = np.maximum(0, z2)
            lg = a2 @ W3 + b3; lg -= lg.max(axis=1, keepdims=True)
            ex = np.exp(lg); probs = ex / ex.sum(axis=1, keepdims=True)
            dl = probs.copy(); dl[np.arange(len(yb)), yb] -= 1.0; dl /= len(yb)
            gW3 = a2.T @ dl + 1e-4 * W3; gb3 = dl.sum(axis=0)
            dz2 = (dl @ W3.T) * (z2 > 0)
            gW2 = a1.T @ dz2 + 1e-4 * W2; gb2 = dz2.sum(axis=0)
            dz1 = (dz2 @ W2.T) * (z1 > 0)
            gW1 = xb.T @ dz1 + 1e-4 * W1; gb1 = dz1.sum(axis=0)
            for k, (p, g) in enumerate(zip(params, [gW1, gb1, gW2, gb2, gW3, gb3])):
                m_a[k] = 0.9 * m_a[k] + 0.1 * g
                v_a[k] = 0.999 * v_a[k] + 0.001 * (g * g)
                p -= lr * (m_a[k] / (1 - 0.9 ** step)) / (np.sqrt(v_a[k] / (1 - 0.999 ** step)) + 1e-8)
    z1 = np.maximum(0, X_va @ W1 + b1)
    z2 = np.maximum(0, z1 @ W2 + b2)
    pred = (z2 @ W3 + b3).argmax(axis=1)
    acc = (pred == y_va).mean() * 100.0
    print(f"HEAD A (24 Single-Lead Classes) Val Accuracy: {acc:.2f}% ({len(y_va)} samples)")
    return W1, b1, W2, b2, W3, b3

sW1, sb1, sW2, sb2, sW3, sb3 = train_softmax_mlp(X_tr, y_tr, X_va, y_va, N_SINGLE_FEAT, 64, 48, N_SINGLE_CLS, epochs=30)

# ============================================================================
# HEAD B: 12-LEAD MULTI-LABEL SIGMOID CLASSIFIER (22 -> 48 -> 32 -> 10)
# Detects co-existing 12-lead anatomical/syndrome patterns simultaneously!
# ============================================================================
MULTILEAD_CLASSES = [
    "lvh_strain",
    "rvh",
    "p_pulmonale",
    "anterior_stemi",
    "inferior_stemi",
    "posterior_stemi",
    "lm_3vd",
    "wellens",
    "brugada_type1",
    "pe_s1q3t3",
]
N_ML_FEAT = 22
N_ML_CLS = len(MULTILEAD_CLASSES)

# 12-Lead feature schema (22 standardized features):
# 0: sokolow_mm / 40
# 1: cornell_mm / 30
# 2: axis_lad (0/1)
# 3: axis_rad (0/1)
# 4: v1_r_dom (0/1)
# 5: v5_v6_deep_s (0/1)
# 6: max_inf_p_amp / 5
# 7: ant_elev_cnt / 4
# 8: inf_elev_cnt / 3
# 9: lat_elev_cnt / 4
# 10: inf_depr_cnt / 3
# 11: lat_depr_cnt / 4
# 12: v1_v3_depr_cnt / 3
# 13: avr_elev_mm / 3
# 14: diff_depr_cnt / 8
# 15: convex_ratio (0..1)
# 16: v2_v3_deep_neg_t (0/1, Wellens)
# 17: v1_v2_coved_neg_t (0/1, Brugada Type 1)
# 18: s1_deep (0/1)
# 19: q3_t3_inv (0/1)
# 20: hr_tachy (0/1)
# 21: is_lbbb (0/1)

N_ML = 24000
Xm = np.zeros((N_ML, N_ML_FEAT), dtype=np.float32)
Ym = np.zeros((N_ML, N_ML_CLS), dtype=np.float32)

# Generate diverse normal + single + multi-label 12-lead combinations
for i in range(N_ML):
    # Base normal 12-lead
    Xm[i, 0] = np.random.uniform(10, 22) / 40.0
    Xm[i, 1] = np.random.uniform(6, 16) / 30.0
    Xm[i, 6] = np.random.uniform(0.6, 1.8) / 5.0
    if np.random.rand() < 0.12:
        Xm[i, 21] = 1.0 # LBBB baseline
    # Randomly activate 0, 1, or 2 co-existing syndromes
    n_active = np.random.choice([0, 1, 1, 1, 2], p=[0.18, 0.28, 0.22, 0.17, 0.15])
    chosen = np.random.choice(N_ML_CLS, size=n_active, replace=False) if n_active > 0 else []
    for c_idx in chosen:
        cname = MULTILEAD_CLASSES[c_idx]
        if cname == "lvh_strain" and Xm[i, 21] < 0.5:
            Ym[i, c_idx] = 1.0
            Xm[i, 0] = np.random.uniform(28, 48) / 40.0
            Xm[i, 1] = np.random.uniform(22, 36) / 30.0
            Xm[i, 2] = 1.0 if np.random.rand() < 0.7 else 0.0
            if np.random.rand() < 0.55:
                Xm[i, 7] = np.random.uniform(2, 3) / 4.0 # LVH concave V1-V3 mimic!
                Xm[i, 15] = 0.0
            if np.random.rand() < 0.5:
                Xm[i, 11] = np.random.uniform(1, 3) / 4.0 # Lateral strain
        elif cname == "rvh":
            Ym[i, c_idx] = 1.0
            Xm[i, 3] = 1.0
            Xm[i, 4] = 1.0
            Xm[i, 5] = 1.0 if np.random.rand() < 0.75 else 0.0
        elif cname == "p_pulmonale":
            Ym[i, c_idx] = 1.0
            Xm[i, 6] = np.random.uniform(2.5, 4.8) / 5.0
        elif cname == "anterior_stemi" and Xm[i, 21] < 0.5:
            Ym[i, c_idx] = 1.0
            Xm[i, 7] = np.random.uniform(2, 4) / 4.0
            Xm[i, 15] = np.random.uniform(0.55, 1.0)
            Xm[i, 10] = np.random.uniform(0, 3) / 3.0
        elif cname == "inferior_stemi" and Xm[i, 21] < 0.5:
            Ym[i, c_idx] = 1.0
            Xm[i, 8] = np.random.uniform(2, 3) / 3.0
            Xm[i, 15] = np.random.uniform(0.5, 1.0)
            Xm[i, 11] = np.random.uniform(1, 2) / 4.0
        elif cname == "posterior_stemi" and Xm[i, 21] < 0.5:
            Ym[i, c_idx] = 1.0
            Xm[i, 12] = np.random.uniform(2, 3) / 3.0
            Xm[i, 4] = 1.0
        elif cname == "lm_3vd" and Xm[i, 21] < 0.5:
            Ym[i, c_idx] = 1.0
            Xm[i, 13] = np.random.uniform(1.0, 3.2) / 3.0
            Xm[i, 14] = np.random.uniform(4, 8) / 8.0
        elif cname == "wellens" and Xm[i, 21] < 0.5:
            Ym[i, c_idx] = 1.0
            Xm[i, 16] = 1.0
            Xm[i, 7] = 0.0
        elif cname == "brugada_type1":
            Ym[i, c_idx] = 1.0
            Xm[i, 17] = 1.0
            Xm[i, 7] = np.random.uniform(1, 2) / 4.0
            Xm[i, 10] = 0.0
        elif cname == "pe_s1q3t3":
            Ym[i, c_idx] = 1.0
            Xm[i, 18] = 1.0
            Xm[i, 19] = 1.0
            Xm[i, 20] = 1.0 if np.random.rand() < 0.85 else 0.0

Xm += np.random.normal(0, 0.02, Xm.shape).astype(np.float32)
sp2 = int(N_ML * 0.85)
Xm_tr, Ym_tr, Xm_va, Ym_va = Xm[:sp2], Ym[:sp2], Xm[sp2:], Ym[sp2:]

def train_sigmoid_mlp(X_tr, Y_tr, X_va, Y_va, n_in, h1, h2, n_out, epochs=28, lr=0.004):
    W1 = np.random.randn(n_in, h1).astype(np.float32) * math.sqrt(2.0 / n_in)
    b1 = np.zeros(h1, dtype=np.float32)
    W2 = np.random.randn(h1, h2).astype(np.float32) * math.sqrt(2.0 / h1)
    b2 = np.zeros(h2, dtype=np.float32)
    W3 = np.random.randn(h2, n_out).astype(np.float32) * math.sqrt(2.0 / h2)
    b3 = np.zeros(n_out, dtype=np.float32)
    params = [W1, b1, W2, b2, W3, b3]
    m_a = [np.zeros_like(p) for p in params]
    v_a = [np.zeros_like(p) for p in params]
    step = 0
    for _ in range(epochs):
        pi = np.random.permutation(len(X_tr))
        for i in range(0, len(X_tr), 256):
            step += 1
            idx = pi[i:i+256]
            xb, yb = X_tr[idx], Y_tr[idx]
            z1 = xb @ W1 + b1; a1 = np.maximum(0, z1)
            z2 = a1 @ W2 + b2; a2 = np.maximum(0, z2)
            lg = np.clip(a2 @ W3 + b3, -15, 15)
            probs = 1.0 / (1.0 + np.exp(-lg))
            dl = (probs - yb) / len(xb)
            gW3 = a2.T @ dl + 1e-4 * W3; gb3 = dl.sum(axis=0)
            dz2 = (dl @ W3.T) * (z2 > 0)
            gW2 = a1.T @ dz2 + 1e-4 * W2; gb2 = dz2.sum(axis=0)
            dz1 = (dz2 @ W2.T) * (z1 > 0)
            gW1 = xb.T @ dz1 + 1e-4 * W1; gb1 = dz1.sum(axis=0)
            for k, (p, g) in enumerate(zip(params, [gW1, gb1, gW2, gb2, gW3, gb3])):
                m_a[k] = 0.9 * m_a[k] + 0.1 * g
                v_a[k] = 0.999 * v_a[k] + 0.001 * (g * g)
                p -= lr * (m_a[k] / (1 - 0.9 ** step)) / (np.sqrt(v_a[k] / (1 - 0.999 ** step)) + 1e-8)
    z1 = np.maximum(0, X_va @ W1 + b1)
    z2 = np.maximum(0, z1 @ W2 + b2)
    probs = 1.0 / (1.0 + np.exp(-np.clip(z2 @ W3 + b3, -15, 15)))
    preds = (probs >= 0.5).astype(np.float32)
    acc = (preds == Y_va).mean() * 100.0
    print(f"HEAD B (10 Multi-Label 12-Lead Syndromes) Element-wise Val Acc: {acc:.2f}% ({len(X_va)} sheets)")
    return W1, b1, W2, b2, W3, b3

mW1, mb1, mW2, mb2, mW3, mb3 = train_sigmoid_mlp(Xm_tr, Ym_tr, Xm_va, Ym_va, N_ML_FEAT, 48, 32, N_ML_CLS, epochs=28)

def r4(arr):
    return np.round(arr.astype(np.float64), 4).tolist()

payload = {
    "version": "2.9.5",
    "single": {
        "classes": SINGLE_CLASSES,
        "W1": r4(sW1), "b1": r4(sb1),
        "W2": r4(sW2), "b2": r4(sb2),
        "W3": r4(sW3), "b3": r4(sb3),
    },
    "multilead": {
        "classes": MULTILEAD_CLASSES,
        "W1": r4(mW1), "b1": r4(mb1),
        "W2": r4(mW2), "b2": r4(mb2),
        "W3": r4(mW3), "b3": r4(mb3),
    },
}
with open("/tmp/ecg_neural_v295.json", "w", encoding="utf-8") as f:
    json.dump(payload, f, separators=(",", ":"))
print("Exported v2.9.5 Dual-Head weights:", len(json.dumps(payload, separators=(",", ":"))), "bytes")
