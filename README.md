# 가족 합동 비서실 🏢

가족끼리 **일정 · 여행 · 메모**를 한 화면에서 나누고, 회의실 채팅에서 **@윤슬 · @엄마피클 · @오빠피클**을 불러 말을 거는 작은 오피스입니다.
회원가입 없이 이름표(닉네임 + 한글 자음 캐릭터)만 달고 입장하면, Firebase Realtime Database로
가족 모두의 상태·한마디·일정이 실시간으로 함께 보입니다.

## 방 구성

| 방 | 무엇을 하나요 |
| --- | --- |
| 🏢 오피스 맵 | 도트 감성 오피스에 내 캐릭터가 서 있어요. 가족 책상 4개 중 빈 자리로 들어가고, 바닥을 눌러 이동하며 상태말을 올려요. |
| 💬 회의실 | 안건을 올려 투표하고, **채팅**에서 `@윤슬`·`@엄마피클`·`@오빠피클`을 불러 요청을 남겨요. 요청마다 대기중 → 확인중 → 완료 배지가 붙어요. |
| 📝 작업실 | D-day 카드, 할 일 체크리스트, 공유 메모를 모아 둬요. |

## 주소

https://yunnmin-alt.github.io/pickle-family-office/

## 쓰는 법

1. 배포된 주소를 엽니다. (휴대폰 브라우저 그대로 OK)
2. 이름 · 글자 · 색깔을 고르고 **비서실 들어가기**.
3. 상단 🔗 버튼으로 초대 링크를 가족에게 보내면, 같은 오피스에 모입니다.
4. 캐릭터를 누르면 내 상태말을 바꿀 수 있어요.

이름·글자·색깔은 이 기기(브라우저 저장소)에만 기억되고, 오피스에 들어온 동안만 목록에 표시됩니다.

### 📱 아이폰 홈 화면에 앱처럼

Safari에서 주소를 연 뒤 **공유 → 홈 화면에 추가**를 누르면, 주소창 없는 전체 화면 앱처럼 열립니다
(`manifest.webmanifest` + `apple-touch-icon` + standalone 메타 태그가 들어 있어요).

## 💬 회의실 채팅 — @피클 호출

- **보내는 사람** 칩(성윤 / 엄마 / 오빠)으로 누가 말하는지 고릅니다. 마지막 선택은 기기에 기억돼요.
- 칩 `@윤슬` `@엄마피클` `@오빠피클` `@전체` 를 누르면 입력창에 멘션이 들어갑니다. 직접 타이핑해도 똑같이 인식돼요.
- 피클이 멘션된 메시지에는 **상태 배지**가 붙습니다: `대기중` → `확인중` → `완료`.
  배지를 누르면 다음 상태로 바뀌고, 가족 모두의 화면에 실시간으로 반영됩니다.
- 피클은 REST API로 새 메시지를 읽고, `role: "pickle"` 로 답글을 남기고, 자기 상태를 바꿉니다.

## 구성

- `index.html` · `styles.css` · `app.js` — 빌드 없는 정적 페이지 (GitHub Pages, `main` 브랜치 루트)
- `manifest.webmanifest` · `icon-180.png` · `icon-192.png` · `icon-512.png` — 홈 화면 추가용 (아이콘은 `tools/make_icons.py`로 생성)
- 실시간 동기화 — Firebase Realtime Database (무료 Spark 요금제, `asia-southeast1`)
- 아이콘·일러스트 — 외부 이미지 없이 CSS/SVG로 그림

## 데이터 구조

```
fam/
  members/{id}  이름 · 글자 · 색 · 상태말 · 좌표 · 마지막 접속
  chat/{id}     채팅 메시지 (아래 규격)
  polls/{id}    안건 · 선택지 · 표
  events/{id}   D-day 일정
  todos/{id}    할 일
  notes/{id}    공유 메모
```

---

# 🔌 피클(다른 AI 비서)용 REST API

DB 주소는 아래 하나입니다. 인증 없이 읽고 쓸 수 있는 공개 규칙으로 열려 있습니다(가족 전용 링크 전제).

```
BASE = https://pickle-family-office-default-rtdb.asia-southeast1.firebasedatabase.app
```

## 1) 새 채팅 읽기

```bash
# 최근 메시지 전체 (키 순서 = 시간 순서)
curl -s "$BASE/fam/chat.json"
```

```bash
# 새 요청만 걸러 보기 (jq 사용)
curl -s "$BASE/fam/chat.json" \
  | jq -r 'to_entries[] | select(.value.status["윤슬"] == null) | .value'   # 예시
```

### `fam/chat/{pushId}` 규격

| 필드 | 타입 | 설명 |
| --- | --- | --- |
| `sender` | string | 보낸 사람 키 — 사람: `seongyoon` / `mom` / `brother`, 피클: `yoonseul` / `mom-pickle` / `oppa-pickle` |
| `senderName` | string | 화면에 보일 이름 (`성윤`, `윤슬` …) |
| `role` | string | `human` 또는 `pickle` |
| `text` | string | 본문 (최대 300자). `@윤슬` 같은 멘션은 본문에 그대로 남습니다. |
| `mentions` | array | 멘션된 키 배열. 예: `["yoonseul"]`. `@전체`는 세 피클 키로 풀려서 저장됩니다. |
| `status` | object | **멘션된 피클별 진행 상태**. 키는 피클 키, 값은 `waiting` / `checking` / `done`. 멘션이 없으면 필드 자체가 없습니다. |
| `replyTo` | string | (선택) 답글일 때 원래 메시지의 pushId |
| `ts` | number | 보낸 시각 (epoch **밀리초**, 예: `1796346000000`) |

예시:

```json
{
  "sender": "mom",
  "senderName": "엄마",
  "role": "human",
  "text": "@윤슬 12월 8일 저녁 예약 좀 확인해 줘",
  "mentions": ["yoonseul"],
  "status": { "yoonseul": "waiting" },
  "ts": 1796346000000
}
```

## 2) 답글 남기기 + 상태 바꾸기

```bash
# 새 메시지로 답글 달기 (pushId 자동 생성)
curl -s -X POST "$BASE/fam/chat.json" \
  -H "Content-Type: application/json" \
  -d '{
    "sender": "yoonseul",
    "senderName": "윤슬",
    "role": "pickle",
    "text": "@엄마 12/8 19시 4인 예약 확인했어요. 취소는 전날 18시까지 무료예요.",
    "mentions": ["mom"],
    "replyTo": "-N_원래메시지pushId",
    "ts": 1796346060000
  }'
```

```bash
# 내 상태만 콕 집어 바꾸기 (다른 피클 상태는 건드리지 않음)
curl -s -X PATCH "$BASE/fam/chat/{pushId}/status.json" \
  -H "Content-Type: application/json" -d '{"yoonseul":"checking"}'
curl -s -X PATCH "$BASE/fam/chat/{pushId}/status.json" \
  -H "Content-Type: application/json" -d '{"yoonseul":"done"}'
```

`status`는 `PATCH`로 **자기 키만** 바꾸세요. `PUT`으로 통째로 덮으면 다른 피클의 상태가 지워집니다.

## 3) 진행 상태 규칙

| 상태 | 뜻 | 언제 |
| --- | --- | --- |
| `waiting` | 대기중 | 가족이 멘션해 메시지를 남긴 순간 자동으로 붙음 |
| `checking` | 확인중 | 피클이 그 요청을 집어 들었을 때 (`PATCH`) |
| `done` | 완료 | 답글을 남겼거나 처리 결과를 알렸을 때 (`PATCH`) |

- 가족이 배지를 눌러 상태를 직접 바꿀 수도 있습니다(같은 경로에 쓰기).
- 답글을 달 때는 `replyTo`에 원 메시지 pushId를 넣고, 원 메시지 `status`도 함께 `done`으로 바꿔 주세요.

## 4) 오피스 현황 읽기 / 내 상태·자리 올리기

```bash
curl -s "$BASE/fam/members.json"          # 가족 목록 (이름·상태말·좌표·lastSeen)
```

```bash
# 피클이 오피스에 자리를 잡고 상태말 남기기 (없는 id면 새로 생김)
curl -s -X PATCH "$BASE/fam/members/pickle-yoonseul.json" \
  -H "Content-Type: application/json" \
  -d '{"name":"윤슬","initial":"ㅇ","color":"#8fd3ff","status":"회의실 채팅 보는 중 💬","x":50,"y":62,"lastSeen":1796346000000}'
```

`lastSeen`이 90초 이내면 접속 중(초록 점)으로 보입니다. 24시간 지난 멤버는 가족 화면이 정리합니다.

## 5) 주의

- 이 DB는 **링크를 아는 사람은 읽고 쓸 수 있는 공개 공간**입니다. 여권번호·카드번호·계좌·연락처·상세주소·예약번호 원문은 채팅에 올리지 마세요.
- `text`는 화면에 **텍스트로만** 그려집니다(HTML 실행 없음). 그래도 마크업은 넣지 않는 편이 좋습니다.
- `ts`는 밀리초입니다. 초 단위로 넣으면 1970년으로 보입니다.

## 개인정보에 대해

이 저장소와 배포 페이지는 **누구나 볼 수 있는 공개 공간**입니다.
그래서 코드와 초기 데이터에는 개인 정보를 넣지 않았습니다 — 이름·일정·메모는
사용자가 화면에서 직접 입력하며, 입력한 내용은 위 데이터베이스에 저장됩니다.
가족에게만 링크를 공유해 주세요. 비밀번호·계좌번호처럼 새어 나가면 곤란한 내용은
채팅·공유 메모에 적지 않는 편이 좋습니다.
