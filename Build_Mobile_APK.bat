@echo off
title Dolly POS Companion - Standalone APK Builder
color 0b
chcp 65001 >nul

echo =====================================================================
echo           DOLLY POS COMPANION - ANDROID STANDALONE APK BUILDER
echo =====================================================================
echo.
echo This utility compiles the Dolly POS Companion mobile application into
echo a standalone Android .apk file that installs directly on any phone.
echo.
echo [1] Build Standalone Android APK (EAS Cloud Build - Free, Instant Link)
echo [2] Prebuild Native Android Project Folder (For Local Android Studio)
echo [3] Launch Live Companion in Expo Go (Fast Shop Wi-Fi LAN - Recommended)
echo [4] Launch Live Companion via Tunnel (External Network)
echo [5] Exit
echo.
echo =====================================================================
set /p choice="Select an option [1, 2, 3, 4, or 5]: "

if "%choice%"=="1" goto BUILD_EAS_APK
if "%choice%"=="2" goto PREBUILD_LOCAL
if "%choice%"=="3" goto RUN_EXPO_GO
if "%choice%"=="4" goto RUN_EXPO_TUNNEL
if "%choice%"=="5" goto QUIT
goto QUIT

:BUILD_EAS_APK
cls
echo =====================================================================
echo            BUILDING STANDALONE ANDROID APK (.apk)
echo =====================================================================
echo.
echo Step 1: Navigating to mobile project directory...
cd /d "%~dp0mobile"

echo.
echo Step 2: Initiating EAS Android APK Preview Build...
echo (If prompted, log in with your free Expo account or press Enter to register)
echo.
call npx --yes eas-cli build -p android --profile preview
echo.
if %errorlevel% neq 0 (
    echo [ERROR] EAS build stopped or was cancelled.
    echo Tip: You can create a free Expo account at https://expo.dev/signup
) else (
    echo [SUCCESS] APK build complete! Download and install the .apk on your phone.
)
goto END

:PREBUILD_LOCAL
cls
echo =====================================================================
echo          GENERATING NATIVE ANDROID PROJECT FOLDER
echo =====================================================================
echo.
cd /d "%~dp0mobile"
echo Generating Android native Gradle project...
call npx expo prebuild --platform android --clean
echo.
echo Native Android folder created at: mobile\android
echo You can open this directory in Android Studio and click Build -> Build APK.
goto END

:RUN_EXPO_GO
cls
echo =====================================================================
echo       STARTING EXPO LIVE COMPANION (FAST SHOP WI-FI LAN)
echo =====================================================================
echo.
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4 Address" ^| findstr "192.168"') do (
    set WIFI_IP=%%a
)
if defined WIFI_IP set WIFI_IP=%WIFI_IP: =%
if defined WIFI_IP set REACT_NATIVE_PACKAGER_HOSTNAME=%WIFI_IP%
if defined WIFI_IP echo Using Shop Wi-Fi IP: %WIFI_IP% (Port 8081)
if defined WIFI_IP echo.
cd /d "%~dp0mobile"
call npx expo start --lan -c
goto END

:RUN_EXPO_TUNNEL
cls
echo =====================================================================
echo          STARTING EXPO LIVE COMPANION (TUNNEL MODE)
echo =====================================================================
echo.
cd /d "%~dp0mobile"
call npx expo start --tunnel
goto END

:QUIT
exit /b 0

:END
echo.
echo =====================================================================
pause
