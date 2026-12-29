"""Train the expense category classifier.   Run:  python train.py

Steps: load data -> merchant-disjoint split -> compare 3 model variants -> save the best (final) model.
Also writes data/demo_transactions.csv (unseen-merchant rows used by the app's 'Load sample data' button).
"""
import json
import os

import joblib
import pandas as pd
from sklearn.metrics import accuracy_score, f1_score
from sklearn.naive_bayes import MultinomialNB

import core

df = pd.read_csv("data/transactions.csv", keep_default_na=False)
train_idx, test_idx = core.split_groups(df)
train, test = df.iloc[train_idx], df.iloc[test_idx]
Xtr, Xte = core.frame_from_df(train), core.frame_from_df(test)
print(f"Train: {len(train)} rows / {train['merchant_id'].nunique()} merchants   "
      f"Test: {len(test)} rows / {test['merchant_id'].nunique()} UNSEEN merchants")

variants = {
    "Naive Bayes (text only)": core.build_pipeline(use_numeric=False, clf=MultinomialNB(alpha=0.1)),
    "Logistic Regression (text only)": core.build_pipeline(use_numeric=False),
    "Logistic Regression (text + amount/date features)": core.build_pipeline(use_numeric=True),
}
comparison = []
for name, pipe in variants.items():
    pipe.fit(Xtr, train["category"])
    pred = pipe.predict(Xte)
    acc, mf1 = accuracy_score(test["category"], pred), f1_score(test["category"], pred, average="macro")
    comparison.append({"model": name, "accuracy": round(acc, 4), "macro_f1": round(mf1, 4)})
    print(f"  {name:52s} accuracy {acc:.3f}   macro-F1 {mf1:.3f}")

final = variants["Logistic Regression (text + amount/date features)"]
os.makedirs("models", exist_ok=True)
joblib.dump(final, "models/model.joblib")
json.dump(comparison, open("models/comparison.json", "w"), indent=2)
test.sample(250, random_state=7).sort_values("date")[["date", "merchant", "description", "amount"]] \
    .to_csv("data/demo_transactions.csv", index=False)
print("Saved models/model.joblib, models/comparison.json and data/demo_transactions.csv")
