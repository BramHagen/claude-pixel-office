@echo off
rem Stopt de pixelkantoor-server (het proces dat op poort 4777 luistert).
for /f "tokens=5" %%p in ('netstat -ano ^| findstr "127.0.0.1:4777" ^| findstr LISTENING') do taskkill /PID %%p /F
