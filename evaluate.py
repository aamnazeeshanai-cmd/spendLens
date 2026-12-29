"""Full evaluation on held-out UNSEEN merchants + robustness tests.   Run:  python evaluate.py

Reports accuracy, per-class precision/recall/F1, macro-F1, confusion matrix, confidence-threshold table,
robustness (misspellings, missing descriptions, unusual amounts, refunds) and category/month totals.
Writes models/metrics.json (shown in the app) and reports/*.
"""
import json
import os
import random

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_recall_fscore_support

import core

df = pd.read_csv("data/transactions.csv", keep_default_na=False)
model = joblib.load("models/model.joblib")
train_idx, test_idx = core.split_groups(df)
train, test = df.iloc[train_idx], df.iloc[test_idx].reset_index(drop=True)
classes = list(model.classes_)
random.seed(1)


def predict(merchants, descriptions, amounts, dates):
    probs = model.predict_proba(core.make_frame(merchants, descriptions, amounts, dates))
    return np.array(classes)[probs.argmax(1)], probs.max(1)


pred, conf = predict(test["merchant"], test["description"], test["amount"], test["date"])
y = test["category"].to_numpy()
acc, macro = accuracy_score(y, pred), f1_score(y, pred, average="macro")
weighted = f1_score(y, pred, average="weighted")
print(f"HELD-OUT TEST: {len(test)} rows from {test['merchant_id'].nunique()} merchants never seen in training")
print(f"Accuracy {acc:.3f}   macro-F1 {macro:.3f}   weighted-F1 {weighted:.3f}\n")

p, r, f, s = precision_recall_fscore_support(y, pred, labels=classes, zero_division=0)
per_class = [{"category": c, "precision": round(a, 3), "recall": round(b, 3), "f1": round(d, 3), "support": int(e)}
             for c, a, b, d, e in zip(classes, p, r, f, s)]
print(f"{'category':20s} precision  recall    f1   support")
for row in per_class:
    print(f"{row['category']:20s}   {row['precision']:.3f}    {row['recall']:.3f}   {row['f1']:.3f}   {row['support']:5d}")

cm = confusion_matrix(y, pred, labels=classes)
fig, ax = plt.subplots(figsize=(9, 7.5))
ax.imshow(cm, cmap="Greens")
ax.set_xticks(range(len(classes)), classes, rotation=45, ha="right")
ax.set_yticks(range(len(classes)), classes)
for i in range(len(classes)):
    for j in range(len(classes)):
        ax.text(j, i, cm[i, j], ha="center", va="center", fontsize=8, color="black" if cm[i, j] < cm.max() / 2 else "white")
ax.set_xlabel("Predicted")
ax.set_ylabel("Actual")
ax.set_title("Confusion matrix (held-out unseen merchants)")
plt.tight_layout()
os.makedirs("reports", exist_ok=True)
plt.savefig("reports/confusion_matrix.png", dpi=150)

print("\nConfidence threshold (below it -> 'Needs review'):")
thresholds = []
for t in [0.0, 0.4, 0.5, 0.6, 0.7, 0.8]:
    keep = conf >= t
    a = float((pred[keep] == y[keep]).mean()) if keep.any() else 0.0
    thresholds.append({"t": t, "auto_pct": round(float(keep.mean()), 3), "accuracy": round(a, 3)})
    print(f"  threshold {t:.1f}: {keep.mean():5.1%} labelled automatically, {a:6.1%} of those correct")


def corrupt(text):
    chars = list(str(text))
    for _ in range(2):
        if len(chars) < 5:
            break
        i = random.randrange(1, len(chars) - 1)
        op = random.choice(["drop", "swap", "sub"])
        if op == "drop":
            del chars[i]
        elif op == "swap":
            chars[i], chars[i + 1] = chars[i + 1], chars[i]
        else:
            chars[i] = random.choice("abcdefghijklmnopqrstuvwxyz")
    return "".join(chars)


def scenario(merchants, descriptions, amounts, dates, truth):
    """Model accuracy, and how the APP would behave (confidence threshold + unusual-amount + no-text rules)."""
    frame = core.make_frame(merchants, descriptions, amounts, dates)
    probs = model.predict_proba(frame)
    guess, cf = np.array(classes)[probs.argmax(1)], probs.max(1)
    truth = np.asarray(truth)
    model_acc = float((guess == truth).mean())
    auto = np.array([core.decide(g, c, t, a)[1] == "auto" for g, c, t, a in zip(guess, cf, frame["text"], np.asarray(amounts, float))])
    auto_acc = float((guess[auto] == truth[auto]).mean()) if auto.any() else None
    return {"model_accuracy": round(model_acc, 3), "auto_pct": round(float(auto.mean()), 3),
            "auto_accuracy": None if auto_acc is None else round(auto_acc, 3)}


m, d, a, dt = test["merchant"], test["description"], test["amount"], test["date"]
flip = test[test["amount"] > 0].sample(300, random_state=3)
neg = (test["amount"] < 0).to_numpy()
robust = [
    ("Unseen merchants (the test set itself)", scenario(m, d, a, dt, y), "merchants never seen in training"),
    ("Misspellings (2 random typos per field)", scenario(m.map(corrupt), d.map(corrupt), a, dt, y), "characters dropped, swapped or replaced"),
    ("Missing description AND merchant", scenario([""] * len(test), [""] * len(test), a, dt, y), "no text: always sent to review"),
    ("Unusual amounts (all amounts x25)", scenario(m, d, a * 25, dt, y), "very large payments are flagged for review"),
    (f"Refunds in the test set (n={int(neg.sum())})", scenario(m[neg], d[neg], a[neg], dt[neg], y[neg]), "negative amounts"),
    ("Simulated refunds (300 payments turned negative)", scenario(flip["merchant"], "REFUND " + flip["description"], -flip["amount"], flip["date"], flip["category"]), "same merchants, sign flipped"),
]
robust = [dict(test=t, note=n, **r) for t, r, n in robust]
print("\nRobustness tests (model accuracy | share the app labels by itself | accuracy of those):")
for row in robust:
    aa = "n/a" if row["auto_accuracy"] is None else f"{row['auto_accuracy']:.3f}"
    print(f"  {row['test']:52s} {row['model_accuracy']:.3f} | {row['auto_pct']:6.1%} | {aa}")

# spending analytics: category x month totals (refunds reduce totals)
df["month"] = df["date"].str[:7]
table = df.pivot_table(index="month", columns="category", values="amount", aggfunc="sum", fill_value=0).round(0)
table.to_csv("reports/category_month_totals.csv")
print("\nCategory x month totals (first 4 months, net of refunds):")
print(table.head(4).astype(int).to_string())

counts = df["category"].value_counts().to_dict()
metrics = {
    "dataset": {"rows": int(len(df)), "synthetic": True, "merchants": int(df["merchant_id"].nunique()),
                "train_rows": int(len(train)), "test_rows": int(len(test)),
                "train_merchants": int(train["merchant_id"].nunique()), "test_merchants": int(test["merchant_id"].nunique()),
                "class_counts": counts,
                "missing_merchant_pct": round(float((df["merchant"].astype(str).str.strip() == "").mean()), 3),
                "refund_pct": round(float((df["amount"] < 0).mean()), 3)},
    "model": {"name": "TF-IDF (character n-grams) + amount/date features + Logistic Regression (balanced)",
              "threshold": core.THRESHOLD},
    "overall": {"accuracy": round(acc, 3), "macro_f1": round(macro, 3), "weighted_f1": round(weighted, 3)},
    "per_class": per_class,
    "comparison": json.load(open("models/comparison.json")),
    "thresholds": thresholds,
    "robustness": robust,
    "confusion": {"labels": classes, "matrix": cm.tolist()},
}
json.dump(metrics, open("models/metrics.json", "w"), indent=2)
print("\nSaved models/metrics.json and reports/confusion_matrix.png")
