@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

title 아기 태동 기록 앱 서버

where py >nul 2>nul
if %errorlevel%==0 (
    py -3 "%~dp0server.py" --open
    goto :done
)

where python >nul 2>nul
if %errorlevel%==0 (
    python "%~dp0server.py" --open
    goto :done
)

where python3 >nul 2>nul
if %errorlevel%==0 (
    python3 "%~dp0server.py" --open
    goto :done
)

echo.
echo [오류] Python 3가 설치되어 있지 않거나 PATH에 등록되어 있지 않습니다.
echo Python 공식 사이트(https://www.python.org)에서 Python 3를 설치한 뒤 다시 실행해 주세요.
echo.
pause
exit /b 1

:done
if not %errorlevel%==0 (
    echo.
    echo 서버가 예기치 않게 종료되었습니다. 오류 메시지를 확인해 주세요.
    pause
)
endlocal
