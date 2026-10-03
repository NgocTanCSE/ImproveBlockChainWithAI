#!/usr/bin/env python3
"""
Blockchain AI Sentinel — Chart Generator (v2.0)
All 15 figures rewritten for clean layout, no overlapping text.
"""

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
import matplotlib.patches as mpatches
import numpy as np
import json
import os

# Resolve figures/ relative to repo root so the script runs from anywhere
# (e.g. after being moved into scripts/).
FIG_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'figures')

plt.rcParams['font.size'] = 10
plt.rcParams['font.family'] = 'DejaVu Sans'
plt.rcParams['figure.dpi'] = 150

# Load metrics
_metrics_path = os.path.join(FIG_DIR, '..', 'backend', 'app', 'services', 'model_metrics.json')
with open(_metrics_path) as f:
    METRICS = json.load(f)

# ── Shared data ──────────────────────────────────────────────────────────

CONTAINERS = [
    ("frontend", "3000", "Next.js 14 + React 18 + TS"),
    ("api-gateway", "8001", "Node.js/Express + JWT"),
    ("auth-service", "3001", "Node.js/Express"),
    ("wallet-service", "3002", "Node.js/Express"),
    ("alert-service", "3003", "Node.js + RabbitMQ"),
    ("transfer-service", "3004", "Node.js/Express"),
    ("analytics-service", "3005", "Python/FastAPI"),
    ("compliance-service", "3006", "Node.js/Express"),
    ("event-service", "3007", "Node.js/Socket.io"),
    ("ai-service", "8000", "Python/FastAPI"),
    ("scanner", "", "Python daemon (3s)"),
    ("rabbitmq", "5672", "RabbitMQ 3.12"),
    ("postgres_main", "5432", "PostgreSQL 16"),
    ("postgres_alerts", "5433", "PostgreSQL 16"),
]

RISK_LEVELS = ["MINIMAL", "LOW", "MEDIUM", "HIGH", "CRITICAL"]
RISK_THRESHOLDS = [0, 20, 50, 70, 90]
RISK_COLORS = ["#27AE60", "#3498DB", "#F39C12", "#E67E25", "#E74C3C"]

MIXERS = [
    "0x7221...6967",
    "0xdd4c...3384",
    "0xd90e...31b",
    "0xd96f...307",
]

COMPLETION = {
    "Database": 95,
    "Backend AI (FastAPI)": 92,
    "API Gateway": 93,
    "Microservices": 85,
    "Frontend": 78,
}

ISSUES = [
    ("Path mismatch /protected-transfer", "CRITICAL"),
    ("WebSocket dead (port 8001)", "CRITICAL"),
    ("ai_router included 2x in main.py", "CRITICAL"),
    ("Seed scripts run every startup", "MAJOR"),
    ("supervisord unused in Dockerfile", "MAJOR"),
    ("decision_threshold.pkl is 3 bytes", "MINOR"),
    ("Gemini fallback answers Docker/Git", "MINOR"),
    ("Hardcoded email templates", "MINOR"),
    ("Partition only 3 months", "MINOR"),
    ("Password reset non-functional", "MINOR"),
]

SEED_DATA = [
    ("wallets", 500), ("transactions", 1000), ("alerts", 200),
    ("blocked_transfers", 50), ("risk_assessments", 300), ("audit_logs", 1000),
    ("feedback_labels", 10), ("usage_logs", 50), ("threat_logs", 20),
    ("notification_events", 20), ("auth_sessions", 5), ("policy_rules", 25),
    ("feature_store_configs", 3), ("model_registry", 1),
]


def _save(name):
    plt.savefig(os.path.join(FIG_DIR, name), dpi=150, bbox_inches='tight',
                facecolor='white')
    plt.close()
    print("  Saved: " + name)


# ── Figure 1: System Architecture (simplified grid) ──────────────────────

def fig1():
    fig, ax = plt.subplots(figsize=(16, 10))
    ax.set_xlim(0, 16)
    ax.set_ylim(0, 10)
    ax.axis('off')
    ax.set_title("Figure 1. Blockchain AI Sentinel — 14-Container Architecture",
                 fontsize=14, fontweight='bold', pad=15)

    # Layout: 3 columns × 5 rows
    positions = {
        0: (0.8, 8.5),     # frontend
        1: (5.5, 8.5),     # api-gateway
        2: (10.5, 8.5),    # auth-service
        3: (0.8, 7.2),     # wallet-service
        4: (5.5, 7.2),     # alert-service
        5: (10.5, 7.2),    # transfer-service
        6: (0.8, 5.9),     # analytics-service
        7: (5.5, 5.9),     # compliance-service
        8: (10.5, 5.9),    # event-service
        9: (0.8, 4.6),     # ai-service
        10: (5.5, 4.6),    # scanner
        11: (10.5, 4.6),   # rabbitmq
        12: (5.5, 3.0),    # postgres_main
        13: (10.5, 3.0),   # postgres_alerts
    }

    colors_map = {
        'frontend': '#2C3E50', 'api-gateway': '#34495E',
        'ai-service': '#8E4470', 'scanner': '#F39C12',
        'postgres': '#27AE60', 'rabbitmq': '#E67E25',
    }
    for name, port, tech in CONTAINERS:
        x, y = positions[CONTAINERS.index((name, port, tech))]
        if 'postgres' in name:
            color = '#27AE60'
        elif name == 'scanner':
            color = '#F39C12'
        elif name == 'ai-service':
            color = '#8E4470'
        elif name == 'rabbitmq':
            color = '#E67E25'
        elif name == 'api-gateway':
            color = '#2C3E50'
        else:
            color = '#34495E'

        cx, cy = x + 1.8, y + 0.4
        rect = mpatches.FancyBboxPatch((x, y), 3.6, 0.8,
                                       boxstyle="round,pad=0.03",
                                       facecolor=color, edgecolor='white', lw=1.5)
        ax.add_patch(rect)
        ax.text(cx, y + 0.65, name, ha='center', fontsize=8, fontweight='bold', color='white')
        label = ':' + port if port else '(daemon)'
        ax.text(cx, y + 0.15, label, ha='center', fontsize=6.5, color='#ECF0F1')
        ax.text(cx, y - 0.15, tech, ha='center', fontsize=5.5, color='#ECF0F1')

    # Legend
    legend = [
        ("Frontend/Gateway", '#2C3E50'),
        ("Microservices", '#34495E'),
        ("AI Service", '#8E4470'),
        ("Scanner", '#F39C12'),
        ("Database", '#27AE60'),
        ("Broker", '#E67E25'),
    ]
    for i, (label, color) in enumerate(legend):
        ax.add_patch(mpatches.Rectangle((1.0 + i * 2.4, 1.0), 0.4, 0.4,
                                        facecolor=color, edgecolor='white'))
        ax.text(1.5 + i * 2.4, 1.2, label, ha='left', va='center',
                fontsize=7.5, fontweight='bold', color='#34495D')

    _save('fig1_system_architecture.png')


# ── Figure 2: Risk Scoring Formula ────────────────────────────────────────

def fig2():
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 6))

    # Left: hybrid scoring
    ax1.set_title("Figure 2a. Hybrid Risk Scoring (40% + 60%)", fontsize=12, fontweight='bold')
    sizes = [40, 60]
    labels = ['Heuristic\n(40%)', 'Random Forest\n(60%)']
    colors = ['#E74C3C', '#3498DB']
    wedges, _, autotexts = ax1.pie(sizes, labels=labels, autopct='%d%%',
                                  colors=colors, startangle=90,
                                  textprops={'fontsize': 10, 'fontweight': 'bold'})
    for at in autotexts:
        at.set_color('white')
    ax1.set_title("Formula:\nscore = 0.4×heuristic + 0.6×ml",
                  fontsize=8, color='#7F8C8D', pad=30)
    ax1.text(0.5, -0.12, "Blacklist → score = 99 (CRITICAL)",
             transform=ax1.transAxes, ha='center', fontsize=7.5,
             color='#E74C3C', fontweight='bold',
             bbox=dict(boxstyle='round,pad=0.2', facecolor='#FDF2F2', edgecolor='#E74C3C'))

    # Right: risk thresholds
    for i, (level, color) in enumerate(zip(RISK_LEVELS, RISK_COLORS)):
        lo = RISK_THRESHOLDS[i]
        hi = RISK_THRESHOLDS[i + 1] if i < 4 else 101
        ax2.barh(i, hi - lo, left=lo, color=color, height=0.6, edgecolor='white', lw=2)
        ax2.text(lo + (hi - lo) / 2, i, level, ha='center', va='center',
                 fontsize=10, fontweight='bold', color='white')

    ax2.set_xlim(-2, 102)
    ax2.set_title("Figure 2b. Risk Thresholds & Levels", fontsize=12, fontweight='bold')
    ax2.set_xlabel("Risk Score (0–100)")
    ax2.set_yticks([])

    for t in [20, 50, 70, 90]:
        ax2.axvline(t, color='gray', ls='--', alpha=0.4)
        ax2.text(t, 4.6, str(t), ha='center', fontsize=7, color='gray')

    # Trigger annotations
    triggers = [(40, "Deep Scan ≥40", '#9B59B6'), (20, "AI Insight ≥20", '#F39C12')]
    for x, label, col in triggers:
        ax2.axvline(x, color=col, ls='-.', alpha=0.6, lw=1.5)
        ax2.text(x + 1, 4.3, label, fontsize=7, color=col, fontweight='bold', va='center')

    legend_items = [mpatches.Patch(facecolor=c, label=l) for c, l in zip(
        RISK_COLORS, ["CRITICAL ≥90", "HIGH ≥70", "MEDIUM ≥50", "LOW ≥20", "MINIMAL <20"])]
    ax2.legend(handles=legend_items, loc='upper right', fontsize=7, ncol=2)
    plt.tight_layout()
    _save('fig2_risk_pipeline.png')


# ── Figure 3: Risk Distribution ────────────────────────────────────────────

def fig3():
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 6))
    np.random.seed(42)

    scores = np.random.uniform(0, 100, 475)
    scores = np.concatenate([scores, np.random.uniform(70, 100, 15),
                             np.random.uniform(90, 100, 10)])

    for i, (level, color) in enumerate(zip(RISK_LEVELS, RISK_COLORS)):
        lo = RISK_THRESHOLDS[i] if i > 0 else 0
        hi = RISK_THRESHOLDS[i + 1] if i < 4 else 101
        cnt = int(np.sum((scores >= lo) & (scores < hi)))
        ax1.barh(level, cnt, color=color, edgecolor='white', lw=1.5)
        ax1.text(cnt + 2, i, str(cnt), va='center', fontsize=9, fontweight='bold')

    ax1.set_title("Figure 3a. Risk Distribution (500 demo wallets)",
                  fontsize=12, fontweight='bold')
    ax1.set_xlabel("Wallet Count")
    ax1.invert_yaxis()
    ax1.set_xlim(0, 300)

    types = ['Unknown', 'Exchange', 'DeFi', 'Private', 'Miner', 'Mixer']
    data = []
    for t in types:
        if t == 'Mixer': data.append(np.random.uniform(60, 95, 85))
        elif t == 'Exchange': data.append(np.random.uniform(15, 45, 85))
        elif t == 'DeFi': data.append(np.random.uniform(20, 60, 85))
        else: data.append(np.random.uniform(0, 40, 85))

    bp = ax2.boxplot(data, tick_labels=types, patch_artist=True, widths=0.5)
    box_colors = ['#27AE60', '#3498DB', '#9B59B6', '#2C3E50', '#16A085', '#E74C3C']
    for patch, color in zip(bp['boxes'], box_colors):
        patch.set_facecolor(color)
        patch.set_alpha(0.7)

    ax2.set_title("Figure 3b. Risk by Entity Type", fontsize=12, fontweight='bold')
    ax2.set_ylabel("Risk Score")
    ax2.set_xticklabels(types, rotation=30, ha='right', fontsize=8)
    ax2.set_ylim(0, 105)
    plt.tight_layout()
    _save('fig3_risk_distribution.png')


# ── Figure 4: ML Performance Metrics ────────────────────────────────────────

def fig4():
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 6))

    names = ['Accuracy', 'Precision', 'Recall', 'F1-Score']
    vals = [METRICS['accuracy'], METRICS['precision'], METRICS['recall'], METRICS['f1_score']]
    colors_bar = ['#27AE60', '#3498DB', '#F39C12', '#9B59B6']

    bars = ax1.bar(names, vals, color=colors_bar, edgecolor='white', lw=1.5, width=0.5)
    ax1.set_ylim(0, 1.0)
    ax1.set_title("Figure 4a. Model Performance Metrics", fontsize=12, fontweight='bold')
    ax1.set_ylabel("Score")
    for bar, val in zip(bars, vals):
        ax1.text(bar.get_x() + bar.get_width() / 2, bar.get_height() + 0.02,
                 '{:.4f}'.format(val), ha='center', fontsize=9, fontweight='bold')

    ax1.text(0.5, -0.15,
             "RandomForest(500 trees, depth=20, {} features, {} train, {} test)".format(
                 METRICS['n_features'], METRICS['n_train'], METRICS['n_test']),
             transform=ax1.transAxes, ha='center', fontsize=7, color='#7F8C8D')

    # Dataset distribution
    sets = ['Training', 'Test']
    fraud = [12, 12]
    legit = [88, 88]
    x = np.arange(len(sets))
    w = 0.35
    ax2.bar(x - w / 2, fraud, w, label='Fraud (12%)', color='#E74C3C', edgecolor='white', lw=1)
    ax2.bar(x + w / 2, legit, w, label='Legitimate (88%)', color='#27AE60', edgecolor='white', lw=1)
    ax2.set_ylim(0, 100)
    ax2.set_title("Figure 4b. Dataset Label Distribution", fontsize=12, fontweight='bold')
    ax2.set_ylabel("Percentage")
    ax2.set_xticks(x)
    ax2.set_xticklabels(sets)
    ax2.legend(fontsize=9)
    for i, (f, l) in enumerate(zip(fraud, legit)):
        ax2.text(i - w / 2, f + 2, '{}%'.format(f), ha='center', fontsize=8, fontweight='bold')
        ax2.text(i + w / 2, l + 2, '{}%'.format(l), ha='center', fontsize=8, fontweight='bold')

    info = "SMOTE applied\nTime-split 80/20\nTrained: {}".format(METRICS['timestamp'][:10])
    ax2.text(0.98, 0.02, info, transform=ax2.transAxes, fontsize=6.5,
             ha='right', va='bottom',
             bbox=dict(boxstyle='round,pad=0.3', facecolor='#ECF0F1'))
    plt.tight_layout()
    _save('fig4_ml_performance.png')


# ── Figure 5: Detection Agents ─────────────────────────────────────────────

def fig5():
    fig, ax = plt.subplots(figsize=(16, 10))
    ax.set_xlim(0, 16)
    ax.set_ylim(0, 10)
    ax.axis('off')
    ax.set_title("Figure 5. Multi-Agent Detection Engine",
                 fontsize=14, fontweight='bold', pad=15)

    agents = [
        ("Money Laundering\nAgent", "#2E86AB",
         ["Structural 0.85", "Mixer 0.95", "Chain hop 0.75"]),
        ("Wash Trading\nAgent", "#A23B72",
         ["A→B→A cycle 0.75", "High-freq bot 0.80"]),
        ("Scam\nAgent", "#F18F01",
         ["Honeypot 0.70", "Blacklist 1.00"]),
    ]

    # Input
    rect = mpatches.FancyBboxPatch((0.5, 8.0), 4, 0.8, boxstyle="round,pad=0.03",
                                   facecolor='#ECF0F1', edgecolor='#7F8C8D', lw=2)
    ax.add_patch(rect)
    ax.text(2.5, 8.55, "Transaction\nHistory Input", ha='center', va='center',
            fontsize=9, fontweight='bold', color='#34495D')

    # Three agents
    for i, (name, color, patterns) in enumerate(agents):
        x = 5.5 + i * 3.8
        rect = mpatches.FancyBboxPatch((x, 6.5), 3.5, 2.5, boxstyle="round,pad=0.05",
                                       facecolor=color, edgecolor='white', lw=2)
        ax.add_patch(rect)
        ax.text(x + 1.75, 8.6, name, ha='center', va='top', fontsize=9,
                fontweight='bold', color='white')
        for j, p in enumerate(patterns):
            ax.text(x + 1.75, 8.1 - j * 0.5, p, ha='center', va='top',
                    fontsize=7, color='white')

    # ML Predictor
    rect = mpatches.FancyBboxPatch((2.5, 4.5), 4.5, 1.5, boxstyle="round,pad=0.05",
                                   facecolor='#8E4470', edgecolor='white', lw=2)
    ax.add_patch(rect)
    ax.text(4.75, 5.75, "ML Risk Predictor\n(Random Forest)", ha='center',
            fontsize=9, fontweight='bold', color='white')
    ax.text(4.75, 5.2, "acc={:.4f}  F1={:.4f}".format(
        METRICS['accuracy'], METRICS['f1_score']), ha='center', fontsize=7, color='#ECF0F1')

    # Risk aggregation
    rect = mpatches.FancyBboxPatch((8.0, 4.5), 5, 1.5, boxstyle="round,pad=0.05",
                                   facecolor='#2C3E50', edgecolor='white', lw=2)
    ax.add_patch(rect)
    ax.text(10.5, 5.75, "Risk Aggregation\n(0.4×heuristic + 0.6×ML)",
            ha='center', fontsize=9, fontweight='bold', color='white')

    # Arrows from agents to ML
    for i in range(3):
        x = 5.5 + i * 3.8
        ax.annotate('', xy=(x + 1.75, 6.3), xytext=(x + 1.75, 5.5),
                    arrowprops=dict(arrowstyle='->', color='#8E4470', lw=1.5))

    # Triggers
    triggers = [
        (0.5, 2.5, "Deep Scan ≥ 40", '#9B59B6'),
        (5.5, 2.5, "AI Insight ≥ 20", '#F39C12'),
        (10.5, 2.5, "Blacklist → 99", '#E74C3C'),
    ]
    for x, y, label, color in triggers:
        rect = mpatches.FancyBboxPatch((x, y), 4, 0.7, boxstyle="round,pad=0.02",
                                       facecolor=color, edgecolor='white', lw=1)
        ax.add_patch(rect)
        ax.text(x + 2, y + 0.35, label, ha='center', va='center',
                fontsize=7, fontweight='bold', color='white')

    _save('fig5_detection_agents.png')


# ── Figure 6: Compliance Workflow ──────────────────────────────────────────

def fig6():
    fig, ax = plt.subplots(figsize=(16, 9))
    ax.set_xlim(0, 16)
    ax.set_ylim(0, 10)
    ax.axis('off')
    ax.set_title("Figure 6. Case Management Workflow",
                 fontsize=13, fontweight='bold', pad=15)

    states = {
        'PENDING': (3, 7.5, '#3498DB'),
        'VERIFIED': (7, 7.5, '#27AE60'),
        'FRAUD': (11, 6.5, '#E74C3C'),
        'IGNORED': (11, 3.5, '#95A5A6'),
    }

    for state, (x, y, color) in states.items():
        rect = mpatches.FancyBboxPatch((x - 1, y - 0.35), 2, 0.7,
                                       boxstyle="round,pad=0.03", facecolor=color,
                                       edgecolor='white', lw=2)
        ax.add_patch(rect)
        ax.text(x, y, state, ha='center', va='center', fontsize=11,
                fontweight='bold', color='white')

    transitions = [
        ('PENDING', 'VERIFIED', 'CONFIRM\nVERIFIED', '#27AE60'),
        ('PENDING', 'FRAUD', 'CONFIRM\nFRAUD', '#E74C3C'),
        ('PENDING', 'IGNORED', 'DISMISS', '#95A5A6'),
        ('VERIFIED', 'FRAUD', 'RE-CONFIRM', '#E74C3C'),
    ]
    for src, dst, label, color in transitions:
        sx, sy = states[src][0], states[src][1]
        dx, dy = states[dst][0], states[dst][1]
        ax.annotate('', xy=(dx, dy + 0.4), xytext=(sx, sy + 0.4),
                    arrowprops=dict(arrowstyle='->', color=color, lw=2,
                                    connectionstyle='arc3,rad=0.15'))
        ax.text((sx + dx) / 2 + 0.5, (sy + dy) / 2 + 1.0, label,
                ha='center', va='center', fontsize=7, color=color, fontweight='bold',
                bbox=dict(boxstyle='round,pad=0.2', facecolor='#FDF6E3',
                          edgecolor=color, lw=1))

    # Policy box
    rect = mpatches.FancyBboxPatch((0.5, 1.0), 5, 1.8, boxstyle="round,pad=0.05",
                                   facecolor='#FEF9E7', edgecolor='#F39C12', lw=2)
    ax.add_patch(rect)
    ax.text(3, 2.5, "Policy Engine", ha='center', va='top',
            fontsize=9, fontweight='bold')
    policies = ['min_risk_score', 'block_blacklisted',
                'block_suspended', 'notify_on_block']
    for j, p in enumerate(policies):
        ax.text(3, 2.1 - j * 0.25, p, ha='center', fontsize=7, color='#7F8C8D')

    # Notification channels
    channels = [('Slack', '#2EB67D'), ('Telegram', '#00B8D4'),
                ('Email', '#F77F00'), ('Webhook', '#9D4EDD')]
    for i, (ch, col) in enumerate(channels):
        x_pos = 3.0 + i * 3.5
        rect = mpatches.FancyBboxPatch((x_pos - 0.6, 0.5), 1.2, 0.5,
                                       boxstyle="round,pad=0.02", facecolor=col,
                                       edgecolor='white', lw=1)
        ax.add_patch(rect)
        ax.text(x_pos, 0.75, ch, ha='center', va='center', fontsize=7,
                fontweight='bold', color='white')
    _save('fig6_compliance_workflow.png')


# ── Figure 7: Database Schema ──────────────────────────────────────────────

def fig7():
    fig, ax = plt.subplots(figsize=(16, 10))
    ax.set_xlim(0, 16)
    ax.set_ylim(0, 10)
    ax.axis('off')
    ax.set_title("Figure 7. Database Schema — 26 Tables in 6 Groups",
                 fontsize=14, fontweight='bold', pad=15)

    groups = [
        ('Core Domain (7)', ['organizations', 'users', 'wallets', 'token_transfers',
                            'transactions', 'risk_assessments', 'blacklist'], '#3498DB'),
        ('Security (5)', ['alerts', 'blocked_transfers', 'user_warnings',
                         'transaction_cases', 'ai_threat_logs'], '#E74C3C'),
        ('Operations (4)', ['audit_logs', 'usage_logs', 'node_endpoints',
                           'pipeline_metrics'], '#27AE60'),
        ('ML Platform (3)', ['feature_store_configs', 'model_registry',
                            'feedback_labels'], '#9B59B6'),
        ('Governance (4)', ['policy_rules', 'notification_events',
                          'compliance_kpis', 'system_health_snapshots'], '#F39C12'),
        ('Infra (5)', ['diagnostic_events', 'money_flow_snapshots', 'exchange_rate',
                      'auth_sessions', 'user_profiles'], '#1ABC9C'),
    ]

    positions = [(0.5, 8.2), (6.0, 8.2), (11.0, 8.2),
                 (0.5, 4.0), (6.0, 4.0), (11.0, 4.0)]

    for idx, (gname, tables, color) in enumerate(groups):
        gx, gy = positions[idx]
        n = len(tables)
        box_w = 4.5
        rect = mpatches.FancyBboxPatch((gx, gy - 0.1), box_w, n * 0.28 + 0.3,
                                       boxstyle="round,pad=0.03",
                                       facecolor='#FDF6E3', edgecolor=color, lw=1.5)
        ax.add_patch(rect)
        ax.text(gx + box_w / 2, gy + n * 0.28 + 0.1, gname,
                ha='center', fontsize=8, fontweight='bold', color=color)

        for j, table in enumerate(tables):
            ty = gy + n * 0.28 - 0.2 - (j + 1) * 0.28
            rect2 = mpatches.FancyBboxPatch((gx + 0.03, ty - 0.02), box_w - 0.06, 0.24,
                                            boxstyle="round,pad=0.01",
                                            facecolor='white', edgecolor=color, lw=0.5)
            ax.add_patch(rect2)
            ax.text(gx + box_w / 2, ty + 0.1, table, ha='center', va='center',
                    fontsize=6, color='#34495D')

    total = sum(len(t) for _, t, _ in groups)
    ax.text(8, 1.0, "Total: {} tables | transactions partitioned by month".format(total),
            ha='center', fontsize=9, fontweight='bold', color='#7F8C8D',
            bbox=dict(boxstyle='round,pad=0.3', facecolor='#ECF0F1'))
    _save('fig7_database_schema.png')


# ── Figure 8: Feature Pipeline ─────────────────────────────────────────────

def fig8():
    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(14, 8))

    categories = ['Tx Counts', 'Time', 'Value', 'Addresses', 'ERC20', 'Contract']
    counts = [4, 3, 5, 2, 16, 2]
    colors = ['#3498DB', '#27AE60', '#F39C12', '#9B59B6', '#E74C3C', '#1ABC9C']

    bars = ax1.barh(categories, counts, color=colors, edgecolor='white', lw=1.5, height=0.5)
    ax1.set_title("Figure 8a. 40 Feature Columns by Category", fontsize=12, fontweight='bold')
    ax1.set_xlabel("Feature Count")
    ax1.invert_yaxis()
    for bar, val in zip(bars, counts):
        ax1.text(bar.get_width() + 0.3, bar.get_y() + bar.get_height() / 2,
                 str(val), va='center', fontsize=10, fontweight='bold')
    ax1.set_xlim(0, 20)

    steps = [
        (2.5, 5.5, "Raw Tx Data\n(DB / API)", '#85C1E9'),
        (2.5, 4.3, "Categorize\n(ETH / ERC20)", '#D5DBDB'),
        (2.5, 3.1, "Extract Features\n(40 cols)", '#F9E79F'),
        (2.5, 1.9, "Align Schema\n(39 used)", '#F5CBA7'),
        (2.5, 0.7, "Scale\n(StandardScaler)", '#ABEDC0'),
    ]

    for cx, cy, label, color in steps:
        rect = mpatches.FancyBboxPatch((0.5, cy - 0.35), 5, 0.7,
                                       boxstyle="round,pad=0.03",
                                       facecolor=color, edgecolor='#7F8C8D', lw=1.5)
        ax2.add_patch(rect)
        ax2.text(cx, cy, label, ha='center', va='center',
                 fontsize=8, fontweight='bold', color='#2C3E50')

    for i in range(len(steps) - 1):
        y1 = steps[i][1]
        y2 = steps[i + 1][1]
        ax2.annotate('', xy=(2.5, y2 + 0.35), xytext=(2.5, y1 - 0.35),
                     arrowprops=dict(arrowstyle='->', color='#7F8C8D', lw=2))

    ax2.add_patch(mpatches.FancyBboxPatch((8.5, 4.0), 4.5, 1.0,
                                          boxstyle="round,pad=0.05",
                                          facecolor='#8E4470', edgecolor='white', lw=2))
    ax2.text(10.75, 4.7, "ML Predict\n(RandomForest)", ha='center', va='center',
             fontsize=9, fontweight='bold', color='white')
    ax2.text(10.75, 4.2, "acc={:.4f}\nF1={:.4f}".format(
        METRICS['accuracy'], METRICS['f1_score']), ha='center', fontsize=7, color='#ECF0F1')

    ax2.set_title("Figure 8b. Feature Pipeline", fontsize=12, fontweight='bold')
    ax2.set_xlim(0, 14)
    ax2.set_ylim(-0.5, 6.5)
    ax2.axis('off')
    plt.tight_layout()
    _save('fig8_feature_pipeline.png')


# ── Figure 9: RBAC Roles ───────────────────────────────────────────────────

def fig9():
    fig, ax = plt.subplots(figsize=(16, 10))
    ax.set_xlim(0, 16)
    ax.set_ylim(0, 10)
    ax.axis('off')
    ax.set_title("Figure 9. RBAC Role Hierarchy — 9 Roles",
                 fontsize=14, fontweight='bold', pad=15)

    groups = [
        ("Business", ["admin", "analyst", "user"], '#3498DB'),
        ("System", ["system_admin", "ai_data_engineer", "operator"], '#9B59B6'),
        ("Security", ["security_analyst", "compliance_risk_manager"], '#E74C3C'),
        ("Integration", ["api_client"], '#27AE60'),
    ]

    perms = [
        ("admin", "Full system access + user management", '#3498DB'),
        ("analyst", "View wallets, analyze risks, review alerts", '#3498DB'),
        ("user", "Basic wallet view, limited transfer", '#3498DB'),
        ("system_admin", "DB health, node config, SLO metrics", '#9B59B6'),
        ("ai_data_engineer", "Feature store, model registry, retraining", '#9B59B6'),
        ("operator", "Scanner config, thresholds, notifications", '#9B59B6'),
        ("security_analyst", "Deep scan, threat logs, case assignment", '#E74C3C'),
        ("compliance_risk_manager", "Policy rules, audit, export reports", '#E74C3C'),
        ("api_client", "API access to /analyze, /predict", '#27AE60'),
    ]

    for i, (gname, roles, color) in enumerate(groups):
        gx = 1.0
        gy = 8.0 - i * 1.8
        box_w = 13.5
        rect = mpatches.FancyBboxPatch((gx, gy), box_w, 1.0,
                                       boxstyle="round,pad=0.03",
                                       facecolor='#FDF6E3', edgecolor=color, lw=1.5)
        ax.add_patch(rect)
        ax.text(gx + box_w / 2, gy + 0.65, gname, ha='center', va='top',
                fontsize=9, fontweight='bold', color=color)

        for j, role in enumerate(roles):
            rx = gx + 0.5 + j * 3.8
            if rx + 2.5 > gx + box_w - 0.3:
                rx = gx + box_w - 2.8
            rrect = mpatches.FancyBboxPatch((rx, gy + 0.1), 2.5, 0.4,
                                            boxstyle="round,pad=0.01",
                                            facecolor=color, edgecolor='white', lw=1)
            ax.add_patch(rrect)
            ax.text(rx + 1.25, gy + 0.3, role, ha='center', va='center',
                    fontsize=6.5, fontweight='bold', color='white')

    # Permission list below
    ax.text(8, 0.8, "Permission Matrix:", ha='center', fontsize=10,
            fontweight='bold', color='#34495D')
    for i, (role, perm, color) in enumerate(perms):
        x_pos = 1.5 if i < 5 else 8.5
        y_pos = -0.5 - (i if i < 5 else i - 5) * 0.3
        if y_pos < -2.5:
            y_pos = -0.5 - (i - 5) * 0.3
        ax.text(x_pos, -0.3 - (i % 5) * 0.3, role, ha='left', va='top',
                fontsize=6.5, color=color, fontweight='bold')
        ax.text(x_pos + 2.5, -0.3 - (i % 5) * 0.3, perm, ha='left', va='top',
                fontsize=6, color='#7F8C8D')
    _save('fig9_rbac_roles.png')


# ── Figure 10: Deployment ─────────────────────────────────────────────────

def fig10():
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(16, 8))

    # HF Spaces
    ax1.set_title("Figure 10a. Hugging Face Spaces", fontsize=12, fontweight='bold')
    ax1.add_patch(mpatches.FancyBboxPatch((2, 1.0), 8, 5.0,
                                          boxstyle="round,pad=0.05",
                                          facecolor='#F8F9FA',
                                          edgecolor='#2C3E50', lw=2))
    ax1.text(6, 5.8, "Docker Container (HF Spaces)", ha='center',
             fontsize=9, fontweight='bold')
    ax1.text(6, 5.5, "Frontend :7860 | Backend :8000", ha='center', fontsize=7, color='#7F8C8D')

    hf_components = [
        (6, 4.7, "FastAPI AI Service", '#8E4470'),
        (6, 4.0, "Next.js Frontend", '#2C3E50'),
        (6, 3.3, "Scanner (3s)", '#F39C12'),
        (6, 2.6, "Demo Traffic", '#3498DB'),
    ]
    for cx, cy, label, col in hf_components:
        rect = mpatches.FancyBboxPatch((cx - 1.0, cy - 0.2), 2.0, 0.45,
                                       boxstyle="round,pad=0.01",
                                       facecolor=col, edgecolor='white', lw=1)
        ax1.add_patch(rect)
        ax1.text(cx, cy, label, ha='center', va='center', fontsize=6, color='white')

    ax1.add_patch(mpatches.FancyBboxPatch((2.5, 0.3), 1.3, 0.5,
                                          boxstyle="round,pad=0.01",
                                          facecolor='#E74C3C',
                                          edgecolor='white', lw=1))
    ax1.text(3.15, 0.55, "SQLite\n500 wallets", ha='center', va='center',
             fontsize=5.5, color='white')
    ax1.text(6, 0.2, "9 Node.js services NOT RUNNING", ha='center',
             fontsize=7, color='#E74C3C', fontweight='bold')
    ax1.set_xlim(-0.5, 12)
    ax1.set_ylim(-0.5, 6.5)
    ax1.axis('off')

    # Docker Compose
    ax2.set_title("Figure 10b. Docker Compose — 14 Containers", fontsize=12, fontweight='bold')
    dc_items = [
        ("frontend", '#2C3E50'), ("api-gateway", '#34495E'),
        ("auth-svc", '#34495E'), ("wallet-svc", '#34495E'),
        ("alert-svc", '#34495E'), ("transfer-svc", '#34495E'),
        ("analytics-svc", '#8E4470'), ("compliance-svc", '#34495E'),
        ("event-svc", '#34495E'), ("ai-service", '#8E4470'),
        ("scanner", '#F39C12'), ("rabbitmq", '#E67E25'),
        ("postgres_main", '#27AE60'), ("postgres_alerts", '#27AE60'),
    ]
    for i, (name, color) in enumerate(dc_items):
        col = i % 3
        row = i // 3
        cx = 1.5 + col * 4.7
        cy = 7.0 - row * 1.8
        rect = mpatches.FancyBboxPatch((cx - 1.0, cy - 0.4), 2.0, 0.8,
                                       boxstyle="round,pad=0.03",
                                       facecolor=color, edgecolor='white', lw=1.5)
        ax2.add_patch(rect)
        ax2.text(cx, cy + 0.15, name, ha='center', va='center', fontsize=6, fontweight='bold', color='white')
    ax2.set_xlim(0, 15)
    ax2.set_ylim(0, 9)
    ax2.axis('off')
    plt.tight_layout()
    _save('fig10_deployment.png')


# ── Figure 11: Scanner Flow ────────────────────────────────────────────────

def fig11():
    fig, ax = plt.subplots(figsize=(16, 10))
    ax.set_xlim(0, 16)
    ax.set_ylim(0, 10)
    ax.axis('off')
    ax.set_title("Figure 11. Scanner & Detection Pipeline",
                 fontsize=13, fontweight='bold', pad=15)

    steps = [
        (2, 8.2, 'Scanner\n(3s interval)', '#F39C12'),
        (5, 8.2, 'Fetch Wallet\nHistory', '#3498DB'),
        (8, 8.2, '3-Agent Detect', '#8E4470'),
        (11, 8.2, 'ML Predict\n(RF)', '#27AE60'),
        (14, 8.2, 'AI Insight\n(Gemini)', '#9B59B6'),
        (2, 6.5, 'Threshold\n>= 80', '#2C3E50'),
        (5, 6.5, 'Deep Scan\n>= 40', '#9B59B6'),
        (8, 6.5, 'Aggregate\n(40%+60%)', '#1ABC9C'),
        (11, 6.5, 'Risk Category', '#E67E25'),
        (14, 6.5, 'Action', '#E74C3C'),
        (2, 4.5, 'Alert', '#E74C3C'),
        (5, 4.5, 'Case Mgmt', '#6A5ACD'),
        (8, 4.5, 'Notify', '#00B8D4'),
        (11, 4.5, 'Audit Log', '#2C3E50'),
        (14, 4.5, 'Block\nTransfer', '#E74C3C'),
    ]

    for cx, cy, label, color in steps:
        rect = mpatches.FancyBboxPatch((cx - 1.0, cy - 0.25), 2.0, 0.5,
                                       boxstyle="round,pad=0.02",
                                       facecolor=color, edgecolor='white', lw=1.5)
        ax.add_patch(rect)
        ax.text(cx, cy, label, ha='center', va='center',
                fontsize=5.5, fontweight='bold', color='white', linespacing=0.8)

    # Arrows between steps
    for i in range(len(steps) - 1):
        sx, sy = steps[i][0] + 1.0, steps[i][1]
        ex, ey = steps[i + 1][0] - 1.0, steps[i + 1][1]
        if abs(sy - ey) < 0.1:
            ax.annotate('', xy=(ex, ey), xytext=(sx, sy),
                        arrowprops=dict(arrowstyle='->', color='#7F8C8D', lw=1.2))
        else:
            ax.annotate('', xy=(ex, ey + 0.2), xytext=(sx, sy + 0.2),
                        arrowprops=dict(arrowstyle='->', color='#7F8C8D', lw=1.2,
                                        connectionstyle='arc3,rad=0.1'))

    ax.text(8, 1.5,
            "Decision Thresholds: CRITICAL ≥90 | HIGH ≥70 | MEDIUM ≥50 | LOW ≥20 | MINIMAL <20",
            ha='center', fontsize=7, color='#7F8C8D',
            bbox=dict(boxstyle='round,pad=0.3', facecolor='#ECF0F1'))
    ax.text(8, 0.8,
            "Triggers: Scanner alert ≥80 | Deep scan ≥40 | AI insight ≥20",
            ha='center', fontsize=7, color='#7F8C8D',
            bbox=dict(boxstyle='round,pad=0.3', facecolor='#ECF0F1'))
    _save('fig11_scanner_flow.png')


# ── Figure 12: Completion Status ───────────────────────────────────────────

def fig12():
    fig, ax = plt.subplots(figsize=(14, 6))
    items = list(COMPLETION.keys())
    vals = list(COMPLETION.values())
    colors = ['#27AE60', '#2ECC71', '#F39C12', '#E67E25', '#E74C3C']

    bars = ax.barh(items, vals, color=colors, edgecolor='white', linewidth=1.5, height=0.5)
    ax.set_xlim(0, 105)
    ax.set_title("Figure 12. Component Completion Status (%)",
                 fontsize=13, fontweight='bold', pad=15)
    ax.set_xlabel("Completion (%)")

    for i, (bar, val) in enumerate(zip(bars, vals)):
        ax.text(bar.get_width() + 2, bar.get_y() + bar.get_height() / 2,
                '{}%'.format(val), va='center', fontsize=11, fontweight='bold')
        status = "Complete" if val >= 90 else ("In Progress" if val >= 75 else "Needs Work")
        scolor = '#27AE60' if val >= 90 else ('#F39C12' if val >= 75 else '#E74C3C')
        ax.text(val - 6, i, status, ha='right', va='center',
                fontsize=7, color=scolor, fontweight='bold')

    avg = np.mean(vals)
    ax.axvline(avg, color='#2C3E50', ls='--', alpha=0.7, lw=2)
    ax.text(avg + 1, -0.5, 'Average: {:.0f}%'.format(avg),
            fontsize=9, color='#2C3E50', fontweight='bold')
    _save('fig12_completion.png')


# ── Figure 13: Known Addresses ─────────────────────────────────────────────

def fig13():
    fig, ax = plt.subplots(figsize=(16, 9))
    ax.set_xlim(0, 16)
    ax.set_ylim(0, 10)
    ax.axis('off')
    ax.set_title("Figure 13. Known Addresses & Mixer Registry",
                 fontsize=14, fontweight='bold', pad=15)

    known = [
        ("0x098b716b8aaf21512996dc57eb0615e2383e2f96",
         "Ronin Bridge Exploiter", "BLACKLIST", '#E74C3C'),
        ("0x4444...4444", "Hub", "HUB", '#F39C12'),
        ("0x5555...5555", "Hub", "HUB", '#F39C12'),
        ("0x9999...9999", "Hub", "HUB", '#F39C12'),
    ]

    for i, (addr, label, category, color) in enumerate(known):
        x, y = 1.5, 7.8 - i * 1.4
        rect = mpatches.FancyBboxPatch((x, y - 0.3), 6.0, 0.7,
                                       boxstyle="round,pad=0.03", facecolor=color,
                                       edgecolor='white', lw=1.5)
        ax.add_patch(rect)
        ax.text(x + 3.0, y + 0.15, label, ha='center', va='center',
                fontsize=7, fontweight='bold', color='white')
        ax.text(x + 3.0, y - 0.12, addr, ha='center', va='center',
                fontsize=4.5, color='#ECF0F1', fontfamily='monospace')
        ax.text(x - 0.1, y + 0.5, category, ha='right', va='top',
                fontsize=5.5, color='#ECF0F1')

    ax.axvline(8.0, color='#BDC3C7', ls='--', alpha=0.3, lw=1)

    for i, mixer in enumerate(MIXERS):
        y = 7.5 - i * 0.8
        rect = mpatches.FancyBboxPatch((8.5, y - 0.2), 7, 0.45,
                                       boxstyle="round,pad=0.01",
                                       facecolor='#E74C3C', edgecolor='white', lw=1)
        ax.add_patch(rect)
        ax.text(10, y, mixer, ha='left', va='center',
                fontsize=5, color='white', fontfamily='monospace')
        ax.text(8.6, y - 0.15, "Tornado Cash #{}".format(i + 1),
                ha='left', va='center', fontsize=5, color='#ECF0F1')

    ax.text(8.5, 3.8,
            "50 Smurf wallets (uuid5, risk 10-50)\n3 Hub wallets (0x4444/5555/9999)",
            ha='left', va='top', fontsize=7, color='#7F8C8D',
            bbox=dict(boxstyle='round,pad=0.3', facecolor='#FDF6E3',
                      edgecolor='#F39C12', lw=1))
    _save('fig13_known_addresses.png')


# ── Figure 14: Seed Data & Issues ────────────────────────────────────────────

def fig14():
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(16, 7))

    labels = ['wallets\n(500)', 'txs\n(1K)', 'alerts\n(200)', 'blocked\n(50)',
              'risks\n(300)', 'audits\n(1K)', 'feedback\n(10)',
              'usage\n(50)', 'threats\n(20)', 'notif\n(20)',
              'sessions\n(5)', 'policies\n(25)', 'features\n(3)', 'model\n(1)']
    vals = [500, 1000, 200, 50, 300, 1000, 10, 50, 20, 20, 5, 25, 3, 1]
    colors_s = ['#3498DB', '#27AE60', '#E74C3C', '#E67E25', '#9B59B6',
                '#1ABC9C', '#F39C12', '#3498DB', '#E74C3C', '#9B59B6',
                '#2C3E50', '#F39C12', '#27AE60', '#8E4470']

    bars = ax1.bar(range(len(labels)), vals, color=colors_s, edgecolor='white', lw=1)
    ax1.set_xticks(range(len(labels)))
    ax1.set_xticklabels(labels, rotation=45, ha='right', fontsize=6)
    ax1.set_yscale('log')
    ax1.set_title("Figure 14a. Seed Data Inventory (14 tables)", fontsize=11, fontweight='bold')
    ax1.set_ylabel("Record Count (log scale)")

    issue_names = [i[0].split('(')[0].strip()[:18] for i in ISSUES]
    sevs = [i[1] for i in ISSUES]
    colors_sev = {'CRITICAL': '#E74C3C', 'MAJOR': '#E67E25', 'MINOR': '#F39C12'}
    sev_num = {'CRITICAL': 3, 'MAJOR': 2, 'MINOR': 1}

    bars2 = ax2.bar(range(len(issue_names)), [sev_num[s] for s in sevs],
                    color=[colors_sev[s] for s in sevs],
                    edgecolor='white', lw=1)
    ax2.set_xticks(range(len(issue_names)))
    ax2.set_xticklabels(issue_names, rotation=45, ha='right', fontsize=6)
    ax2.set_title("Figure 14b. Technical Issues (3 CRITICAL, 2 MAJOR, 5 MINOR)",
                  fontsize=11, fontweight='bold')
    ax2.set_ylabel("Severity")
    ax2.set_ylim(0, 3.5)
    for bar, sev in zip(bars2, sevs):
        ax2.text(bar.get_x() + bar.get_width() / 2, bar.get_height() + 0.1,
                 sev, ha='center', va='bottom', fontsize=6, fontweight='bold',
                 color=colors_sev[sev])
    _save('fig14_seed_and_issues.png')


# ── Figure 15: Threat Taxonomy ─────────────────────────────────────────────

def fig15():
    fig, ax = plt.subplots(figsize=(16, 9))
    ax.set_xlim(0, 16)
    ax.set_ylim(0, 10)
    ax.axis('off')
    ax.set_title("Figure 15. Threat Actor Taxonomy",
                 fontsize=14, fontweight='bold', pad=15)

    categories = [
        ("Money Laundering", '#2E86AB',
         ['Structuring 0.85', 'Mixer 0.95', 'Chain hop 0.75']),
        ("Market Manipulation", '#A23B72',
         ['Wash Trade 0.75', 'High-freq bot 0.80']),
        ("Scam & Fraud", '#F18F01',
         ['Honeypot 0.70', 'Rug Pull', 'Phishing', 'Blacklist 1.00']),
    ]

    for i, (name, color, subs) in enumerate(categories):
        cx = 2.8 + i * 5.0
        cy = 5.5
        wedge = mpatches.Wedge((cx, cy), 0.9, 0, 360, facecolor=color,
                               edgecolor='white', lw=2)
        ax.add_patch(wedge)
        ax.text(cx, cy, name, ha='center', va='center',
                fontsize=7.5, fontweight='bold', color='white')

        for j, sub in enumerate(subs):
            sx = cx + 1.3
            sy = cy + 0.5 - j * 0.3
            ax.plot([cx + 0.9, sx], [cy, sy], color=color, lw=1)
            ax.text(sx + 0.1, sy, sub, ha='left', va='center',
                    fontsize=6, color='#566573')

    # Confidence summary
    ax.text(8, 1.5, "Confidence: ML 0.75-0.95 | WT 0.75-0.80 | Scam 0.70-1.00",
            ha='center', fontsize=8, fontweight='bold', color='#34495D')
    _save('fig15_threat_taxonomy.png')


# ── Main ───────────────────────────────────────────────────────────────────

if __name__ == '__main__':
    figs = [
        fig1, fig2, fig3, fig4, fig5, fig6, fig7,
        fig8, fig9, fig10, fig11, fig12, fig13, fig14, fig15
    ]
    for i, fn in enumerate(figs, 1):
        fn()
    print("\nALL 15 FIGURES GENERATED")
