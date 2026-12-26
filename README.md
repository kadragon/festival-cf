# Festival Korea

공공데이터 기반 전국 축제·공연·행사 정보 앱. Cloudflare Workers로 배포.

## 로컬 개발

Node.js 22.x (minimum 22.19.0) · pnpm 11.0.3

```bash
# 1. 의존성 설치
pnpm install

# 2. 환경변수 설정
cp .dev.vars.example .dev.vars
# .dev.vars에 DATA_GO_KR_APIKEY 값 입력

# 3. Next.js dev 서버 (일반 개발)
pnpm dev

# 4. Workers 런타임 프리뷰
pnpm preview
# → http://localhost:8787
```

## 환경변수

| 이름 | 설명 |
|------|------|
| `DATA_GO_KR_APIKEY` | 공공데이터포털 서비스키 (URL-encoded). TourAPI, 표준데이터 2종, KCISA에 사용 |
| `KOPIS_API_KEY` | 공연예술통합전산망 서비스키. 없으면 공연 목록만 빠짐 |

- **로컬**: `.dev.vars` 파일
- **프로덕션**: Cloudflare Workers 대시보드 → Settings → Variables and Secrets → **Secret** 타입으로 등록

## 배포

GitHub 저장소를 Cloudflare Workers Builds에 연결:

- **Build command**: `pnpm run build:worker`
- **Node version**: `NODE_VERSION=22` (minimum 22.19.0)

push → 자동 빌드 및 배포.

수동 배포:
```bash
pnpm run deploy
```

## 기술 스택

- Next.js 16 (App Router)
- Cloudflare Workers (`@opennextjs/cloudflare`)
- Tailwind CSS v4
- 데이터: 한국관광공사 TourAPI, 전국문화축제표준데이터, 전국공연행사정보표준데이터, KOPIS, 한국문화정보원(2027-02-11까지)
