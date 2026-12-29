"""Generate a SYNTHETIC labelled expense dataset -> data/transactions.csv

Everything here is fictional: merchant names, amounts and dates are randomly generated.
No real bank data, account numbers or personal identifiers are used.

Columns: date, merchant, description, amount, category, merchant_id
  - amount < 0 means a refund
  - merchant_id is a generator artefact used only to keep each merchant in ONE side of the
    train/test split (so the test set contains truly unseen merchants)
Run:  python generate_data.py
"""
import math
import os
import random
from datetime import date, timedelta

import pandas as pd

random.seed(42)
ANCHOR = date(2026, 12, 1)                 # the data covers the 12 months before this date
START = ANCHOR - timedelta(days=365)
TOTAL_ROWS = 6000

PREFIXES = ["Saffron", "Crimson", "Golden", "Urban", "Royal", "Ember", "Olive", "Mango", "Pepper", "Hearth",
            "Velvet", "Copper", "Basil", "Lantern", "Cedar", "Maple", "Coral", "Jade", "Amber", "Silver",
            "Harbor", "Meadow", "Summit", "Willow", "Falcon", "Orchid", "Indigo", "Marble", "Nimbus", "Sunrise"]
TYPES = {
    "Food & Dining": ["Kitchen", "Cafe", "Grill", "Diner", "Bakery", "Biryani House", "Pizza Co", "Burger Bar",
                      "Chai Point", "Noodle House", "Bistro", "Roast House", "Juice Bar", "Dessert Lab"],
    "Groceries": ["Mart", "Supermarket", "Grocers", "Fresh Market", "Cash & Carry", "Provision Store",
                  "Veg & Fruit", "Dairy Farm", "Bulk Foods", "Super Store"],
    "Transport": ["Ride", "Cabs", "Fuel Station", "Petrol Pump", "Metro Card", "Bus Pass", "Parking",
                  "Auto Care", "Toll", "Car Wash", "CNG"],
    "Bills & Utilities": ["Power Co", "Gas Utility", "Water Board", "Broadband", "Telecom", "Mobile Credit",
                          "Fibre Net", "Electricity", "Internet Services", "Cable"],
    "Rent": ["Property Mgmt", "Landlord", "Realty", "Apartments", "Housing Society", "Estates", "Rentals"],
    "Shopping": ["Boutique", "Electronics", "Fashion House", "Footwear", "Gadget Hub", "Home Decor",
                 "Jewellers", "Outlet", "Mobile Shop", "Gift Shop", "Online Store"],
    "Health": ["Pharmacy", "Clinic", "Hospital", "Diagnostics", "Dental Care", "Eye Care", "Medical Centre",
               "Lab", "Wellness", "Physio"],
    "Entertainment": ["Cinemas", "Streaming", "Gaming", "Music", "Arcade", "Concerts", "Play Zone", "Bowling",
                      "TV Plus", "Events"],
    "Education": ["Academy", "University", "School", "Tuition Centre", "Institute", "Learning", "Courses",
                  "College", "Books", "Exam Board"],
    "Travel": ["Airways", "Hotels", "Resorts", "Tours", "Travels", "Air Tickets", "Guest House", "Railways",
               "Holiday Co", "Inn"],
}
# words that often appear in a bank memo and hint at the category (used in ~60% of rows)
HINTS = {
    "Food & Dining": ["ORDER", "DINE IN", "TAKEAWAY", "MEAL"],
    "Groceries": ["GROCERY", "WEEKLY SHOP", "PROVISIONS"],
    "Transport": ["RIDE", "FARE", "FUEL", "TRIP", "PARKING"],
    "Bills & Utilities": ["BILL", "BILL PAYMENT", "RECHARGE", "MONTHLY"],
    "Rent": ["RENT", "RENT FOR", "MONTHLY RENT"],
    "Shopping": ["ORDER", "PURCHASE", "SHOPPING"],
    "Health": ["CONSULT", "MEDS", "LAB TEST", "CHECKUP"],
    "Entertainment": ["SUBSCRIPTION", "TICKETS", "SEASON PASS", "MEMBERSHIP"],
    "Education": ["FEE", "TUITION", "COURSE", "SEMESTER"],
    "Travel": ["BOOKING", "TICKET", "STAY", "RESERVATION"],
}
# typical payment size: (median, spread) -> log-normal, so amounts overlap between categories
AMOUNT = {"Food & Dining": (800, .6), "Groceries": (4500, .6), "Transport": (700, .9),
          "Bills & Utilities": (4000, .8), "Rent": (35000, .35), "Shopping": (4500, .9),
          "Health": (2500, .9), "Entertainment": (1200, .7), "Education": (12000, .9), "Travel": (25000, .9)}
# deliberately imbalanced, like real spending
WEIGHTS = {"Food & Dining": .19, "Groceries": .16, "Transport": .15, "Bills & Utilities": .12,
           "Shopping": .11, "Entertainment": .07, "Health": .06, "Education": .05, "Rent": .05, "Travel": .04}
SYLLABLES = ["zen", "lum", "vex", "kor", "mir", "tal", "nov", "qua", "bri", "sol", "dax", "fen", "ryn", "tro"]
PRE = ["POS PURCHASE", "DEBIT CARD", "ONLINE PAYMENT", "CARD TXN", "PAYMENT TO", "", "", ""]
SUF = ["", "", "BRANCH 12", "MAIN ST", "MALL", "ONLINE", "STORE 7"]


def brand_name():
    word = "".join(random.choice(SYLLABLES) for _ in range(random.choice([2, 3]))).capitalize()
    return word + random.choice(["", "", " Co", " Ltd"])


def make_merchants():
    used, merchants = set(), []
    for cat in WEIGHTS:
        target = 30 if cat == "Rent" else 56
        names = set()
        while len(names) < target:
            name = brand_name() if random.random() < .22 else f"{random.choice(PREFIXES)} {random.choice(TYPES[cat])}"
            if name not in used:
                used.add(name)
                names.add(name)
        merchants += [(cat, n) for n in sorted(names)]
    return merchants          # index in this list = merchant_id


def typo(text):
    if len(text) < 5:
        return text
    i = random.randrange(1, len(text) - 2)
    kind = random.choice(["drop", "swap", "double"])
    if kind == "drop":
        return text[:i] + text[i + 1:]
    if kind == "swap":
        return text[:i] + text[i + 1] + text[i] + text[i + 2:]
    return text[:i] + text[i] + text[i:]


def pick_date(cat):
    d = START + timedelta(days=random.randrange(365))
    if cat == "Rent" and random.random() < .85:
        d = d.replace(day=random.randint(1, 5))
    if cat == "Bills & Utilities" and random.random() < .7:
        d = d.replace(day=random.randint(8, 26))
    return d


def make_row(cat, mid, name):
    median, sigma = AMOUNT[cat]
    amount = max(50, round(random.lognormvariate(math.log(median), sigma), -1))
    shown = typo(name) if random.random() < .12 else name
    if random.random() < .12:
        shown = shown.replace(" ", "")
    merchant_text, hint = shown, (random.choice(HINTS[cat]) if random.random() < .6 else "")
    if random.random() < .03:                      # missing merchant text
        merchant_text, hint = "", ""
    ref = random.choice(["", f"#{random.randint(100, 9999)}", f"{random.randint(10000, 99999)}",
                         f"*{random.choice('ABCDEFGH')}{random.randint(10, 99)}"])
    desc = " ".join(f"{random.choice(PRE)} {merchant_text} {hint} {ref} {random.choice(SUF)}".split())
    if random.random() < .03:                      # refund: negative amount
        desc, amount = "REFUND " + desc, -amount
    return {"date": pick_date(cat).isoformat(), "merchant": merchant_text, "description": desc,
            "amount": amount, "category": cat, "merchant_id": mid}


def main():
    merchants = make_merchants()
    by_cat = {}
    for mid, (cat, name) in enumerate(merchants):
        by_cat.setdefault(cat, []).append((mid, name))
    rows = []
    for cat, w in WEIGHTS.items():
        pool = by_cat[cat]
        popularity = [1 / (rank + 1) ** .5 for rank in range(len(pool))]   # a few favourite merchants
        for _ in range(round(TOTAL_ROWS * w)):
            mid, name = random.choices(pool, weights=popularity)[0]
            rows.append(make_row(cat, mid, name))
    df = pd.DataFrame(rows).sample(frac=1, random_state=42).sort_values("date").reset_index(drop=True)
    os.makedirs("data", exist_ok=True)
    df.to_csv("data/transactions.csv", index=False)
    print("Wrote data/transactions.csv:", len(df), "rows,", df["merchant_id"].nunique(), "fictional merchants")
    print(df.head(8).to_string(index=False))


if __name__ == "__main__":
    main()
