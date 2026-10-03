"""Seed demo wallets and transactions for traffic simulation.

Tat ca seed script deu su dung merge voi id la primary key. Neu id thay doi
moi lan chay, merge se luon INSERT tao duplicate. Phuong phap sua: dung
deterministic ID (uuid5) tu address, hoac kiem tra so luong da ton tai.
"""

import uuid
import random
from datetime import datetime, timezone, timedelta
from sqlalchemy.orm import Session
from app.models import models as m
from app.core.database import engine, Base

# 50 deterministic smurf addresses (khong thay doi giua cac lan seed)
DEMO_SMURFS = [
    f"0x{uuid.uuid5(uuid.NAMESPACE_OID, f'demo-smurf-{i}').hex[:40]}"
    for i in range(50)
]

# 3 hub addresses — deterministic ID tu address
HUB_ADDRESSES = [
    "0x4444444444444444444444444444444444444444",
    "0x5555555555555555555555555555555555555555",
    "0x9999999999999999999999999999999999999999",
]


def seed():
    Base.metadata.create_all(bind=engine)
    session: Session = Session(bind=engine)
    try:
        # 1. Smurf accounts — chi chi tao neu chua du so luong
        existing_smurfs = session.query(m.Wallet).filter(
            m.Wallet.address.in_(DEMO_SMURFS)
        ).count()
        smurfs_to_add = 50 - existing_smurfs
        if smurfs_to_add > 0:
            to_add = DEMO_SMURFS[existing_smurfs:]
            for addr in to_add:
                wallet = m.Wallet(
                    id=str(uuid.uuid5(uuid.NAMESPACE_OID, addr)),
                    address=addr,
                    risk_score=random.uniform(10, 50),
                    account_status="active",
                    total_transactions=0,
                )
                session.merge(wallet)
            print(f"Added {smurfs_to_add} new smurf wallets (total existing: {existing_smurfs})")
        else:
            print(f"All 50 smurf wallets already exist — skipping")

        # 2. Hub addresses — merge voi deterministic ID (always update risk_score)
        for addr in HUB_ADDRESSES:
            wallet = m.Wallet(
                id=str(uuid.uuid5(uuid.NAMESPACE_OID, addr)),
                address=addr,
                risk_score=random.uniform(40, 80),
                account_status="under_review",
            )
            session.merge(wallet)

        session.commit()
        print("Demo wallets seeded (idempotent): 50 smurfs + 3 hubs")
    except Exception as e:
        session.rollback()
        print(f"Seed failed: {e}")
    finally:
        session.close()


if __name__ == "__main__":
    seed()
