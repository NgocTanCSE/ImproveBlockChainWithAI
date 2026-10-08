#!/usr/bin/env bash
# Sentinel Operator On-Chain Stress & Attack Simulation Console Launcher
cd "$(dirname "$0")"
python3 scripts/stress_console.py "$@"
