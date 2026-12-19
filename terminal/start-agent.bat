@echo off
title PolyStrata Agent (本机控制 8097)
cd /d "D:\Strata\polystrata\terminal"
"D:\Strata\polystrata\terminal\.venv\Scripts\python.exe" "D:\Strata\polystrata\terminal\serve\agent.py" --port 8097
if errorlevel 1 pause
