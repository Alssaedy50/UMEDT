import json
import math
import numpy as np

np.random.seed(42)

CLASSES = [
    "nsr",
    "sinus_tachy",
    "sinus_brady",
    "afib",
    "aflutter",
    "svt",
    "vtach",
    "torsades",
    "vfib",
    "av_block_1",
    "av_block_3",
    "lbbb",
    "rbbb",
    "stemi_anterior",
    "stemi_inferior",
    "hyperkalemia",
]
NUM_CLASSES = len(CLASSES)
NUM_FEATURES = 20

# Feature schema (20 standardized continuous features in ~[0, 1] or [-1, 1]):
# 0: hr / 200
# 1: rr_cv / 50
# 2: p_ratio (0..1)
# 3: pr_ms / 300
# 4: qrs_ms / 200
# 5: qtc_f / 600
# 6: st_mm / 5 (clamped -1.5..2.0)
# 7: st_convex (0 or 1)
# 8: t_to_r_ratio (0..1.5)
# 9: flutter_score (0..1)
# 10: flat_baseline_frac (0..1)
# 11: crest_factor / 8 (sharp QRS ~0.5..1.0, sinusoidal VT/TdP/VF ~0.18..0.38)
# 12: spindle_ratio / 5 (0..1.5)
# 13: zcr_hz / 10 (0..1.2)
# 14: band_2_4_ratio (0..1, VTach/TdP spectral energy)
# 15: band_4_6_ratio (0..1, Flutter spectral energy)
# 16: spectral_entropy (0..1, high for VFib/AFib)
# 17: qrs_net_v1_neg (0..1, 1 if deep negative V1)
# 18: has_terminal_r_prime (0 or 1)
# 19: is_inferior_lead (0 or 1)

def u(lo, hi, n):
    return np.random.uniform(lo, hi, n)

def gen_class(cls_idx, n=1200):
    X = np.zeros((n, NUM_FEATURES), dtype=np.float32)
    c = CLASSES[cls_idx]
    # Defaults (NSR-like baseline)
    X[:, 0] = u(60, 98, n) / 200.0
    X[:, 1] = u(1, 9, n) / 50.0
    X[:, 2] = u(0.65, 1.0, n)
    X[:, 3] = u(120, 198, n) / 300.0
    X[:, 4] = u(55, 102, n) / 200.0
    X[:, 5] = u(330, 445, n) / 600.0
    X[:, 6] = u(-0.4, 0.8, n) / 5.0
    X[:, 7] = 0.0
    X[:, 8] = u(0.15, 0.48, n)
    X[:, 9] = u(0.0, 0.25, n)
    X[:, 10] = u(0.45, 0.82, n)
    X[:, 11] = u(3.6, 7.2, n) / 8.0
    X[:, 12] = u(1.0, 1.5, n) / 5.0
    X[:, 13] = u(0.8, 2.1, n) / 10.0
    X[:, 14] = u(0.10, 0.32, n)
    X[:, 15] = u(0.05, 0.22, n)
    X[:, 16] = u(0.35, 0.62, n)
    X[:, 17] = u(0.0, 0.15, n)
    X[:, 18] = 0.0
    X[:, 19] = (np.random.rand(n) < 0.4).astype(np.float32)

    if c == "nsr":
        pass
    elif c == "sinus_tachy":
        X[:, 0] = u(105, 160, n) / 200.0
        X[:, 2] = u(0.55, 1.0, n)
        X[:, 4] = u(55, 98, n) / 200.0
        X[:, 10] = u(0.32, 0.68, n)
        X[:, 11] = u(3.2, 6.5, n) / 8.0
    elif c == "sinus_brady":
        X[:, 0] = u(34, 57, n) / 200.0
        X[:, 2] = u(0.60, 1.0, n)
        X[:, 10] = u(0.58, 0.88, n)
    elif c == "afib":
        X[:, 0] = u(65, 165, n) / 200.0
        X[:, 1] = u(14, 48, n) / 50.0
        X[:, 2] = u(0.0, 0.38, n)
        X[:, 3] = 0.0
        X[:, 9] = u(0.0, 0.35, n)
        X[:, 16] = u(0.58, 0.85, n)
    elif c == "aflutter":
        rates = np.random.choice([75, 100, 150], size=n) + u(-8, 8, n)
        X[:, 0] = rates / 200.0
        X[:, 1] = u(1, 14, n) / 50.0
        X[:, 2] = u(0.0, 0.65, n)
        X[:, 3] = u(0, 115, n) / 300.0
        X[:, 9] = u(0.46, 0.96, n)
        X[:, 10] = u(0.15, 0.50, n)
        X[:, 15] = u(0.42, 0.85, n)
    elif c == "svt":
        X[:, 0] = u(150, 220, n) / 200.0
        X[:, 1] = u(0.5, 6.5, n) / 50.0
        X[:, 2] = u(0.0, 0.38, n)
        X[:, 3] = 0.0
        X[:, 4] = u(55, 98, n) / 200.0
        X[:, 9] = u(0.0, 0.35, n)
        X[:, 10] = u(0.28, 0.60, n)
        X[:, 11] = u(3.3, 6.5, n) / 8.0
    elif c == "vtach":
        X[:, 0] = u(138, 225, n) / 200.0
        X[:, 1] = u(1, 14, n) / 50.0
        X[:, 2] = u(0.0, 0.80, n) # T-wave can mimic P-wave in fast VTach!
        X[:, 3] = u(0, 150, n) / 300.0
        X[:, 4] = u(108, 195, n) / 200.0 # Includes borderline 108-120ms wide complexes!
        X[:, 6] = u(-5.0, 5.5, n) / 5.0 # Discordant ST elevation/depression!
        X[:, 7] = (np.random.rand(n) < 0.5).astype(np.float32)
        X[:, 10] = u(0.02, 0.28, n) # Key physics: NO flat isoelectric baseline!
        X[:, 11] = u(1.5, 3.2, n) / 8.0 # Broader, lower crest factor
        X[:, 12] = u(1.0, 1.55, n) / 5.0 # Monomorphic (not spindle!)
        X[:, 13] = u(2.2, 4.2, n) / 10.0
        X[:, 14] = u(0.45, 0.88, n) # Strong 2-4 Hz ventricular energy
        X[:, 16] = u(0.20, 0.52, n) # Periodic/monomorphic -> low entropy
    elif c == "torsades":
        X[:, 0] = 0.0
        X[:, 1] = u(20, 50, n) / 50.0
        X[:, 2] = 0.0
        X[:, 3] = 0.0
        X[:, 4] = u(140, 220, n) / 200.0
        X[:, 10] = u(0.04, 0.25, n)
        X[:, 11] = u(1.5, 3.0, n) / 8.0
        X[:, 12] = u(1.85, 5.2, n) / 5.0 # Strong spindle waxing/waning!
        X[:, 13] = u(2.4, 5.8, n) / 10.0
        X[:, 14] = u(0.42, 0.85, n)
        X[:, 16] = u(0.42, 0.72, n)
    elif c == "vfib":
        X[:, 0] = 0.0
        X[:, 1] = u(25, 50, n) / 50.0
        X[:, 2] = 0.0
        X[:, 3] = 0.0
        X[:, 4] = u(120, 220, n) / 200.0
        X[:, 10] = u(0.04, 0.26, n)
        X[:, 11] = u(1.4, 2.8, n) / 8.0
        X[:, 12] = u(1.0, 1.75, n) / 5.0
        X[:, 13] = u(3.5, 8.8, n) / 10.0
        X[:, 14] = u(0.25, 0.65, n)
        X[:, 16] = u(0.68, 0.96, n) # Chaotic high entropy
    elif c == "av_block_1":
        X[:, 0] = u(55, 95, n) / 200.0
        X[:, 2] = u(0.65, 1.0, n)
        X[:, 3] = u(212, 320, n) / 300.0
    elif c == "av_block_3":
        X[:, 0] = u(26, 44, n) / 200.0
        X[:, 1] = u(1, 8, n) / 50.0
        X[:, 2] = u(0.25, 0.75, n)
        X[:, 3] = 0.0
        X[:, 4] = u(95, 165, n) / 200.0
        X[:, 10] = u(0.62, 0.90, n)
    elif c == "lbbb":
        X[:, 0] = u(58, 115, n) / 200.0
        X[:, 4] = u(122, 180, n) / 200.0
        X[:, 6] = u(0.5, 5.5, n) / 5.0 # Appropriate discordant ST elevation in V1-V3!
        X[:, 10] = u(0.35, 0.72, n)
        X[:, 17] = u(0.7, 1.0, n) # Deep negative QS/rS in V1
        X[:, 18] = 0.0
    elif c == "rbbb":
        X[:, 0] = u(58, 115, n) / 200.0
        X[:, 4] = u(122, 175, n) / 200.0
        X[:, 10] = u(0.35, 0.72, n)
        X[:, 17] = 0.0
        X[:, 18] = 1.0 # True terminal R' in V1
    elif c == "stemi_anterior":
        X[:, 0] = u(62, 125, n) / 200.0
        X[:, 4] = u(60, 108, n) / 200.0
        X[:, 6] = u(2.0, 7.5, n) / 5.0
        X[:, 7] = (np.random.rand(n) < 0.85).astype(np.float32) # Convex
        X[:, 10] = u(0.32, 0.70, n)
        X[:, 19] = 0.0
    elif c == "stemi_inferior":
        X[:, 0] = u(55, 115, n) / 200.0
        X[:, 4] = u(60, 108, n) / 200.0
        X[:, 6] = u(1.6, 6.5, n) / 5.0
        X[:, 7] = (np.random.rand(n) < 0.80).astype(np.float32)
        X[:, 10] = u(0.32, 0.70, n)
        X[:, 19] = 1.0
    elif c == "hyperkalemia":
        X[:, 0] = u(55, 105, n) / 200.0
        X[:, 4] = u(65, 115, n) / 200.0
        X[:, 8] = u(0.68, 1.35, n) # Tall peaked T wave
        X[:, 6] = u(-0.4, 0.8, n) / 5.0

    # Add realistic measurement jitter
    X += np.random.normal(0, 0.025, X.shape).astype(np.float32)
    y = np.full(n, cls_idx, dtype=np.int64)
    return X, y

Xs, ys = [], []
for idx in range(NUM_CLASSES):
    xi, yi = gen_class(idx, 1200)
    Xs.append(xi)
    ys.append(yi)

X_all = np.vstack(Xs)
y_all = np.concatenate(ys)
perm = np.random.permutation(len(y_all))
X_all, y_all = X_all[perm], y_all[perm]

split = int(len(y_all) * 0.82)
X_tr, y_tr = X_all[:split], y_all[:split]
X_va, y_va = X_all[split:], y_all[split:]

# Compact MLP: 20 -> 40 (ReLU) -> 28 (ReLU) -> 16 (Softmax)
H1, H2 = 40, 28
W1 = np.random.randn(NUM_FEATURES, H1).astype(np.float32) * math.sqrt(2.0 / NUM_FEATURES)
b1 = np.zeros(H1, dtype=np.float32)
W2 = np.random.randn(H1, H2).astype(np.float32) * math.sqrt(2.0 / H1)
b2 = np.zeros(H2, dtype=np.float32)
W3 = np.random.randn(H2, NUM_CLASSES).astype(np.float32) * math.sqrt(2.0 / H2)
b3 = np.zeros(NUM_CLASSES, dtype=np.float32)

params = [W1, b1, W2, b2, W3, b3]
m_adam = [np.zeros_like(p) for p in params]
v_adam = [np.zeros_like(p) for p in params]

def forward(X):
    z1 = X @ W1 + b1
    a1 = np.maximum(0, z1)
    z2 = a1 @ W2 + b2
    a2 = np.maximum(0, z2)
    logits = a2 @ W3 + b3
    logits -= logits.max(axis=1, keepdims=True)
    ex = np.exp(logits)
    probs = ex / ex.sum(axis=1, keepdims=True)
    return z1, a1, z2, a2, probs

lr = 0.004
wd = 1e-4
batch_size = 256
step = 0
for epoch in range(28):
    p_idx = np.random.permutation(len(y_tr))
    for i in range(0, len(y_tr), batch_size):
        step += 1
        idx = p_idx[i:i+batch_size]
        xb, yb = X_tr[idx], y_tr[idx]
        z1, a1, z2, a2, probs = forward(xb)
        bs = len(yb)
        dlogits = probs.copy()
        dlogits[np.arange(bs), yb] -= 1.0
        dlogits /= bs

        gW3 = a2.T @ dlogits + wd * W3
        gb3 = dlogits.sum(axis=0)
        da2 = dlogits @ W3.T
        dz2 = da2 * (z2 > 0)

        gW2 = a1.T @ dz2 + wd * W2
        gb2 = dz2.sum(axis=0)
        da1 = dz2 @ W2.T
        dz1 = da1 * (z1 > 0)

        gW1 = xb.T @ dz1 + wd * W1
        gb1 = dz1.sum(axis=0)

        grads = [gW1, gb1, gW2, gb2, gW3, gb3]
        for k, (p, g) in enumerate(zip(params, grads)):
            m_adam[k] = 0.9 * m_adam[k] + 0.1 * g
            v_adam[k] = 0.999 * v_adam[k] + 0.001 * (g * g)
            m_hat = m_adam[k] / (1 - 0.9 ** step)
            v_hat = v_adam[k] / (1 - 0.999 ** step)
            p -= lr * m_hat / (np.sqrt(v_hat) + 1e-8)

_, _, _, _, va_probs = forward(X_va)
va_pred = va_probs.argmax(axis=1)
va_acc = (va_pred == y_va).mean() * 100.0
print(f"Validation Accuracy across {NUM_CLASSES} ECG classes ({len(y_va)} samples): {va_acc:.2f}%")
for ci, cname in enumerate(CLASSES):
    mask = y_va == ci
    acc_c = (va_pred[mask] == ci).mean() * 100.0
    print(f"  {cname:16s}: {acc_c:.1f}%")

def r4(arr):
    return np.round(arr.astype(np.float64), 4).tolist()

payload = {
    "version": "2.9.0",
    "architecture": [NUM_FEATURES, H1, H2, NUM_CLASSES],
    "classes": CLASSES,
    "W1": r4(W1),
    "b1": r4(b1),
    "W2": r4(W2),
    "b2": r4(b2),
    "W3": r4(W3),
    "b3": r4(b3),
}
with open("/tmp/ecg_neural_weights.json", "w", encoding="utf-8") as f:
    json.dump(payload, f, separators=(",", ":"))
print("Exported compact weights JSON:", len(json.dumps(payload, separators=(",", ":"))), "bytes")
