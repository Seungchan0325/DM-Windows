# InstagramDM (Windows)

[English](README.en.md)

> 이 프로젝트는 [yeonfish6040/DM](https://github.com/yeonfish6040/DM)(macOS용 SwiftUI 앱)을 포크하여 Windows용으로 포팅한 버전입니다.

Instagram 웹 DM에 연결하는 Windows용 Electron(TypeScript + React) 데스크톱 앱입니다. Windows 10/11을 지원하며, 원본 macOS 앱의 로컬 파이프 CDP 통신·세션 분리·포커스 기반 읽음 방지·DM 파서(`resources/DMPage.js`)를 Windows 환경으로 포팅했습니다.

## 설치와 실행

### Windows 실행 파일 다운로드 (v0.1.0)
- [설치 파일 (NSIS, x64)](https://github.com/Seungchan0325/DM-Windows/releases/download/v0.1.0/InstagramDM-0.1.0-Windows-x64-setup.exe)
- [포터블 (단일 실행 파일, x64)](https://github.com/Seungchan0325/DM-Windows/releases/download/v0.1.0/InstagramDM-0.1.0-Windows-x64-portable.exe)

### 소스에서 실행
Node.js 20 이상이 필요합니다.

```powershell
npm install
npm run start
```

개발 모드(Vite HMR + Electron):

```powershell
npm run dev
```

### Windows 설치 파일 / 포터블 빌드

```powershell
npm run dist:win
```

`release/` 디렉터리에 NSIS 설치 파일과 포터블 `.exe`가 생성됩니다.

### 내장 Chromium 포함 (선택 사항)
별도 설치 없이도 Windows에 설치된 **Google Chrome**, **Microsoft Edge**, **Brave**, **Chromium**을 자동 감지합니다. 앱에 Ungoogled Chromium을 직접 포함해 배포하려면 Windows용 Chromium `.zip`을 내려받은 뒤 아래 스크립트를 실행합니다.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/embed-chromium.ps1 -ZipPath C:\path\to\ungoogled-chromium-win64.zip
```

## 첫 실행과 로그인

1. 처음 실행하면 앱 언어를 선택합니다. 기본값은 **시스템 언어**이며, **한국어** 또는 **English**를 직접 선택할 수 있습니다. 이후에는 왼쪽 상단 메뉴의 **언어…**에서 변경합니다.
2. **Instagram 로그인**을 누릅니다. 휴대폰 패스키를 사용하려면 **패스키로 로그인…**을 눌러 Chromium 창에서 Instagram QR 코드를 표시하고 휴대폰으로 스캔합니다. 로그인 후 앱이 받은편지함을 엽니다.
3. 별도로 설치한 브라우저는 메뉴의 **Chromium 선택…**에서 `.exe` 파일을 직접 지정하거나 `--chromium <경로>` 인수로 실행할 수 있습니다.

앱은 `%APPDATA%\InstagramDM\Profiles`에 자체 브라우저 프로필을 둡니다. 기본 브라우저 프로필과 완전히 분리되며, 앱과 Chromium은 외부 TCP 포트를 열지 않고 Windows CRT 파이프(`--remote-debugging-pipe`, fd 3/4)로만 통신합니다.

## 로그인 화면과 세션 전달

- 인앱 로그인 창은 비영구 메모리 세션(`Electron` in-memory partition)을 사용하며 `instagram.com`과 `facebook.com` HTTPS 페이지만 허용합니다.
- Instagram 받은편지함(`/direct/inbox/`)에 도달하면 `instagram.com` 및 `www.instagram.com` 범위의 유효한 쿠키만 로컬 파이프로 Chromium에 전달합니다. 앱은 아이디, 비밀번호, 인증 코드, 웹 저장소를 읽지 않습니다.
- 로그인 경로 추정은 `%APPDATA%\InstagramDM\logs\login-flow.log`에 쿼리·프래그먼트·미등록 경로·쿠키 값 없이 기록됩니다.

## 주요 기능

- 받은편지함, 대화 검색, 무한 스크롤 페이지네이션, 메시지 화면, 텍스트 작성 및 전송
- 연속 발신자 묶기, 상대 입력 중 표시, 이전 메시지 스크롤 불러오기(읽던 위치 유지)
- DOM 및 `/api/v1/direct_v2/` JSON 응답 기반 읽음 확인(체크/빈 원) 및 수신 WebSocket 프레임 집계
- 창 포커스를 잃으면 열린 대화 탭을 `frozen` 상태로 일시정지하고 별도 받은편지함 탭에서만 새 메시지를 감지해 Windows 알림 발송(대화방을 열지 않음)
- 사진·동영상 미리보기 및 인앱 재생, 사진·동영상·스티커 전송, 인용 답장, 반응 추가·취소, 메시지 우클릭 메뉴 및 Instagram 옵션 패널(수정·전송 취소 등)
- Windows 시스템 다크/라이트 테마 자동 대응 및 한국어/영어 지원
