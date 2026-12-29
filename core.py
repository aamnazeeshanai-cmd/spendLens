"""Shared helpers: categories, privacy masking, text cleaning and feature building.

Used by train.py, evaluate.py and app.py so the SAME cleaning is applied everywhere.
"""
import re

import numpy as np
import pandas as pd

CATEGORIES = ["Food & Dining", "Groceries", "Transport", "Bills & Utilities", "Rent",
              "Shopping", "Health", "Entertainment", "Education", "Travel"]
REVIEW = "Needs review"
THRESHOLD = 0.6          # below this confidence, a person should check the category
UNUSUAL_AMOUNT = 60000   # about the 99th percentile of training amounts: larger payments go to review
LOG_MIN, LOG_MAX = np.log1p(50), np.log1p(UNUSUAL_AMOUNT)   # amounts are clipped to this range
NUMERIC_WEIGHT = 0.3     # makes the amount a supporting hint, not the main signal

# generic banking words that say nothing about the category
NOISE = re.compile(r"\b(pos|purchase|debit|credit|card|online|payment|payments|ibft|transfer|atm|txn|"
                   r"ref|refund|reversal|pvt|ltd|branch|masked)\b")
ID_RUN = re.compile(r"\d{8,}")                                   # long digit runs = account/phone numbers
IBAN = re.compile(r"\b[A-Za-z]{2}\d{2}[A-Za-z0-9]{10,30}\b")      # IBAN-like identifiers


def mask_identifiers(text):
    """Privacy: hide account numbers / long identifiers before anything is stored or predicted."""
    text = IBAN.sub("[masked]", str(text or ""))
    return ID_RUN.sub("[masked]", text)


def clean_text(text):
    """lowercase -> drop banking words -> drop digits/symbols -> collapse spaces."""
    text = str(text or "").lower().replace("[masked]", " ")
    text = NOISE.sub(" ", text)
    text = re.sub(r"[\d#*]+", " ", text)
    text = re.sub(r"[^a-z\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def make_frame(merchants, descriptions, amounts, dates):
    """Turn raw transaction fields into the model's input table (text + numeric features)."""
    amounts = np.asarray(amounts, dtype=float)
    dt = pd.to_datetime(pd.Series(list(dates)), errors="coerce")
    dom = (dt.dt.day.fillna(15).to_numpy() / 31.0)
    text = [clean_text(f"{m or ''} {d or ''}") for m, d in zip(merchants, descriptions)]
    return pd.DataFrame({
        "text": text,
        "log_amt": np.clip(np.log1p(np.abs(amounts)), LOG_MIN, LOG_MAX),  # payment size, log scale, clipped
        "is_refund": (amounts < 0).astype(float),  # negative amount = refund
        "dom": dom,                                # day of month (rent is early, bills mid-month)
    })


def shrink_numeric(values):
    """Down-weight the numeric features (module-level so the saved model can be loaded anywhere)."""
    return values * NUMERIC_WEIGHT


def decide(guess, confidence, text, amount):
    """The app's decision rule. Returns (category_or_REVIEW, status, reason)."""
    if not str(text).strip():
        return REVIEW, "review", "No merchant or description text"
    if abs(float(amount)) > UNUSUAL_AMOUNT:
        return REVIEW, "review", "Unusual amount, please confirm"
    if confidence < THRESHOLD:
        return REVIEW, "review", "Low confidence"
    return guess, "auto", ""


def frame_from_df(df):
    return make_frame(df["merchant"].fillna(""), df["description"].fillna(""), df["amount"], df["date"])


def split_groups(df, seed=42):
    """Merchant-disjoint split: every merchant is either in train or in test, never both.
    This makes the test set a genuine 'unseen merchants' test."""
    from sklearn.model_selection import GroupShuffleSplit
    gss = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=seed)
    train_idx, test_idx = next(gss.split(df, groups=df["merchant_id"]))
    return train_idx, test_idx


def build_pipeline(use_numeric=True, clf=None):
    from sklearn.compose import ColumnTransformer
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import FunctionTransformer, StandardScaler
    parts = [("text", TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5), min_df=2, sublinear_tf=True), "text")]
    if use_numeric:
        numeric = Pipeline([("scale", StandardScaler()), ("shrink", FunctionTransformer(shrink_numeric))])
        parts.append(("num", numeric, ["log_amt", "is_refund", "dom"]))
    return Pipeline([
        ("features", ColumnTransformer(parts)),
        ("clf", clf or LogisticRegression(max_iter=3000, class_weight="balanced", C=5)),
    ])
