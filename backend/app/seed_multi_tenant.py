import uuid
import random
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from passlib.context import CryptContext

from app.core.database import Base, DATABASE_URL
from app.models.models import (
    Organization, User, Wallet, Transaction, 
    Alert, PolicyRule, AuditLog, NodeEndpoint
)

_pwd_ctx = CryptContext(schemes=["bcrypt"], deprecated="auto")


engine = create_engine(DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
db = SessionLocal()

def seed_data():
    print("Starting Multi-Tenant Seeding...")

   
    org_gbv = Organization(
        id=uuid.uuid4(),
        name="Global Bank Vietnam",
        slug="gbv",
        contact_email="admin@gbv.com",
        is_active=True
    )
    org_dntu = Organization(
        id=uuid.uuid4(),
        name="DNTU Exchange",
        slug="dntu",
        contact_email="security@dntu.edu.vn",
        is_active=True
    )
    db.add_all([org_gbv, org_dntu])
    db.flush()

   
   
    sys_admin = User(
        username="sysadmin",
        email="admin@sentinel.ai",
        password_hash=_pwd_ctx.hash("Admin@123"),
        role="system_admin",
        is_active=True
    )
   
    gbv_analyst = User(
        username="gbv_analyst",
        email="analyst@gbv.com",
        password_hash=_pwd_ctx.hash("GbV@12345"),
        role="security_analyst",
        organization_id=org_gbv.id,
        is_active=True
    )
   
    dntu_compliance = User(
        username="dntu_risk",
        email="risk@dntu.edu.vn",
        password_hash=_pwd_ctx.hash("Risk@789"),
        role="compliance_risk_manager",
        organization_id=org_dntu.id,
        is_active=True
    )
    db.add_all([sys_admin, gbv_analyst, dntu_compliance])
    db.flush()

   
    nodes = [
        NodeEndpoint(id=1, provider_name="anvil_local", chain="ethereum", endpoint_url="http://blockchain-node:8545", priority=10),
        NodeEndpoint(id=2, provider_name="Infura Backup", chain="ethereum", endpoint_url="https://mainnet.infura.io/v3/demo", priority=20)
    ]
    db.add_all(nodes)

   
    rules = [
        PolicyRule(id=1, rule_name="GBV High Risk Block", organization_id=org_gbv.id, min_risk_score=85.0, block_blacklisted=True),
        PolicyRule(id=2, rule_name="DNTU Standard Compliance", organization_id=org_dntu.id, min_risk_score=75.0, block_blacklisted=True)
    ]
    db.add_all(rules)

   
    for org in [org_gbv, org_dntu]:
        print(f"Seeding data for {org.name}...")
        for i in range(5):
            addr = "0x" + uuid.uuid4().hex[:40]
            wallet = Wallet(
                id=random.randint(1000, 999999),
                address=addr,
                label=f"{org.slug}_wallet_{i}",
                organization_id=org.id,
                risk_score=random.uniform(0, 100),
                total_transactions=random.randint(10, 100)
            )
            db.add(wallet)
            db.flush()

           
            tx = Transaction(
                id=random.randint(1000, 999999),
                tx_hash="0x" + uuid.uuid4().hex + uuid.uuid4().hex,
                from_address="0x" + uuid.uuid4().hex[:40],
                to_address=addr,
                value=Decimal(str(random.uniform(0.1, 5.0) * 10**18)),
                organization_id=org.id,
                case_status="PENDING",
                timestamp=datetime.now(timezone.utc) - timedelta(hours=random.randint(1, 48))
            )
            db.add(tx)

           
            if wallet.risk_score > 70:
                alert = Alert(
                    id=random.randint(1000, 999999),
                    wallet_address=addr,
                    alert_type="HIGH_RISK_INFLOW",
                    severity="HIGH" if wallet.risk_score > 85 else "MEDIUM",
                    message=f"Suspicious activity detected for {org.name} client",
                    risk_score=wallet.risk_score,
                    organization_id=org.id
                )
                db.add(alert)

    db.commit()
    print("Multi-Tenant Seeding Completed Successfully!")

if __name__ == "__main__":
    try:
        seed_data()
    except Exception as e:
        print(f"Error seeding data: {e}")
        db.rollback()
    finally:
        db.close()
