# Phát triển

[English](DEVELOPMENT.md) · Tiếng Việt · [Tài liệu](README.md)

## Chạy local và nhiều instance

Chạy local không cần Redis: toàn bộ state nằm trong RAM của tiến trình `npm start`. Muốn thử đúng như bản Vercel (nhiều server dùng chung state) thì đặt `REDIS_URL=redis://localhost:6379` rồi chạy `npm start` ở hai terminal với `PORT` khác nhau, mở mỗi cổng một tab, hai tab vẫn thấy cùng một văn phòng. `vercel dev` cũng dùng được nếu bạn cần chạy chính xác hàm `api/ws.js`, nhưng không bắt buộc.

## Cấu trúc

```
api/ws.js            hàm Vercel nhận WebSocket (export http server có gắn WebSocketServer)
api/health.js        báo đã cấu hình Redis chưa; ?deep=KEY ping Redis thật và báo số kết nối
api/rooms.js         danh sách phòng + số người online cho màn hình vào (CDN cache 10 giây)
lib/room-list.js     đếm người mỗi phòng bằng 1 lệnh store, cache ngắn trong tiến trình
scripts/check-store.js  kiểm tra một Redis có chạy được game không
lib/realtime.js      logic game và nối WebSocket, không biết đang chạy ở đâu
lib/world.js         bố cục văn phòng, loại đồ vật, vật cản và hàm va chạm (cố định)
lib/store-redis.js   state dùng chung + pub/sub trong Redis (script Lua nguyên tử)
lib/store-memory.js  cùng giao diện nhưng trong RAM, cho local và test
lib/config.js        chọn store theo biến môi trường
server.js            chạy local: file tĩnh + WebSocket ở /api/ws
public/              index.html, style.css, game.js (mạng, input, HUD), audio.js (âm thanh WebAudio),
                     scene3d.js (cảnh 3D) và các module *3d.js tạo nên nó, vendor/ (three.js chép sẵn),
                     assets/textures/ (texture sàn CC0), assets/audio/ (va chạm CC0)
test/                world.js (bố cục, đường đi), smoke.js (end-to-end, RAM), shared.js (Redis thật, hai instance)
vercel.json          thư mục tĩnh và maxDuration
docs/                hướng dẫn chơi, deploy, kiến trúc, phát triển và adr/
```

## Test

```bash
npm test
```

`test/world.js` kiểm tra bố cục và đường đi. `test/smoke.js` chạy server thật bằng WebSocket thật với store trong RAM (gồm AFK, giới hạn kết nối/phòng và công tắc tắt khẩn cấp). `test/shared.js` chạy cùng một bộ kiểm tra hợp đồng cho store RAM và Redis, rồi bật hai server dùng chung một Redis để chơi xuyên instance (đập chung một món từ hai instance, reconnect sang instance khác, giới hạn IP xuyên instance, instance chết đột ngột). Nó tự bật `redis-server` tạm trên cổng trống; nếu máy không có `redis-server` thì phần Redis được bỏ qua và in dòng `SKIP`. Có thể trỏ tới Redis có sẵn bằng `TEST_REDIS_URL`. Máy không có `redis-server`? Chạy `npm run test:redis`: lệnh này bật một container Redis tạm bằng podman hoặc docker (`scripts/test-with-redis.sh`), chạy đủ bộ test rồi xóa container; lần đầu sẽ kéo image `redis:7-alpine`.

### Kiểm tra nhanh và xác minh đầy đủ

`npm test` chạy cùng các bộ gameplay/store trong các tiến trình Node riêng, tối đa bốn bộ đồng thời và báo thời gian từng bộ. Nhóm RAM và Redis chạy chồng nhau (mặc định mỗi nhóm hai slot). Nhóm RAM xóa các biến URL Redis khỏi môi trường tiến trình con. Trong nhóm Redis, `office-patrol`, `profk` và `health` phải xong trước khi chạy `shared.js`: sự kiện deploy toàn cục và phép đo PUBLISH toàn Redis của nó không được ảnh hưởng fixture Redis khác. Nhóm RAM vẫn có thể chạy cùng `shared.js`. `TEST_JOBS=1 npm test` chạy tuần tự để debug; giảm `TEST_JOBS` trên máy yếu nếu chờ mạng bị timeout. Không rút ngắn cooldown game hay khoảng quan sát assertion phủ định. Contract lease của store dùng TTL fixture 250 ms và chờ hết hạn 350 ms thay vì kiểm tra lease 3 giây bằng thời gian thật.

| Thay đổi / mục đích | Lệnh |
| --- | --- |
| Phản hồi nhanh cho layout và luật thuần | `npm run test:unit` (viewport, world, boss, snakes, duel; không có integration Redis/mạng) |
| Một tính năng trong lúc sửa | `node test/moles.js`, hoặc lệnh browser `test:*` liên quan |
| Xác minh cuối cho gameplay/server/store, hoặc sửa helper/runner test dùng chung | `npm run test:redis` (đã bao gồm `npm test`; không chạy lại cả hai khi code chưa đổi) |
| Renderer, điều khiển, CSS hoặc UI khác | Các bộ browser liên quan; thêm gameplay/store nếu đổi hành vi server |
| Chỉ sửa tài liệu | Kiểm tra nội dung và liên kết local |

Repo không có pre-commit hook hay CI workflow tự chạy mọi thứ. `AGENTS.md` yêu cầu chạy Redis đầy đủ khi sửa `lib/`. Trong lúc sửa, chạy test tập trung; khi hoàn tất mới chạy xác minh đầy đủ cần thiết một lần. `test:unit` dùng để phản hồi nhanh, không thay thế integration. Test identity và điểm Postgres vẫn là lệnh riêng bên dưới; `npm test` không chạy toàn bộ browser/database suite.

## Dựng hình và nâng cấp thư viện

Hình 3D gồm hình học dựng bằng code và bốn ảnh sàn có giấy phép. Quyết định và số đo: [ADR 0013](adr/0013-office-art-pipeline.md).

| Module trong `public/` | Nội dung |
| --- | --- |
| `geometry3d.js` | Hàm dựng khối (`box`, `sbox`, `pillow`, `turned`, `merge`…), đổ bóng tính sẵn, và một material có ánh sáng dùng chung cho mọi thứ (`makeBodyMaterial`) |
| `screens3d.js` | Atlas hình trên màn hình, poster và biển báo, đường chân trời ngoài cửa sổ |
| `furniture3d.js` | Cả 22 loại đồ: nguyên vẹn, móp méo, thành xác, và các mảnh văng ra |
| `office3d.js` | Sàn, tường, kính, cửa sổ, cửa, và màu của từng phòng (`STYLE`) |
| `characters3d.js` | Người chơi, VKL, TML, DMM, Prof. K, và đồ họ cầm |
| `scene3d.js` | Camera, đèn, batch, chuyển động, hiệu ứng, chọn vật, chất lượng |

- **Một kiểu đỉnh, một material.** Màu đỉnh mang màu sơn, alpha mang độ bóng, nên cả chiếc bàn cùng mọi thứ trên đó chỉ là một draw. `material.clone()` làm mất phần sửa shader: hãy gọi lại `makeBodyMaterial()`.
- **Texture** (ambientCG, CC0, `public/assets/textures/`, ghi chú giấy phép trong `License.txt`): bản đồ màu gỗ, thảm, gạch và tấm kim loại 512 px (khoảng 0,36 MB), nhuộm màu trong `FLOOR_FILES` ở `office3d.js`. Thiếu file thì dùng màu trơn.
- **Ánh sáng sàn được tính sẵn một lần** (`bakeFloor`): bóng ở chân tường và dưới đồ đạc, nắng cửa sổ và sắc màu của phòng nằm trong một texture nhỏ mà shader của sàn đọc. Không có lớp phủ nên không có gì nhấp nháy với thảm.
- **Nhân vật** (`makeCharacter`): mỗi người là một mesh có da với 15 xương. Màu da, tóc, quần áo và kính suy ra từ ID nên ai cũng thấy cùng một đồng nghiệp. `updatePlayer` tạo chuyển động bằng code. Bên trái là +x; gối gập khi `shin.rotation.x` dương. Nẹp của VKL ở chân phải, gậy ở tay trái. Geometry có `userData.shared` (búa, ly, súng điện, gậy) không bị hủy cùng người chơi.
- **Hư hại** có ba dạng: nguyên, `battered()` từ 40% sát thương (vết nứt, màn hình lỗi), và `wreck(variant)`. ID của món đồ chọn một trong các `WRECK_VARIANTS` nên mọi client, kể cả người vào sau, thấy cùng một xác. Màn hình trên bàn bị sập sẽ rơi theo. Cả ba chỉ được dựng khi cần lần đầu.
- **Va chạm**: `fx.hit` hất món đồ ra xa cú đánh và hiện ngôi sao, `fx.smash` thêm dăm gỗ, kính hoặc giấy theo loại, `fxRepair` đánh dấu đồ mới thay. Búa chạm đích 83 ms sau khi bấm. Khi bật `prefers-reduced-motion`, camera không rung.
- **Hình trên màn hình** đi theo màu của instance để dịch chỗ đọc atlas (`cellOffset`), nên các màn hình trong batch vẫn hiện nội dung khác nhau.
- **Đồ trong suốt** (`updateVeil`): món đồ cao nằm giữa camera và nhân vật của bạn sẽ trở nên trong mờ.
- **Texture trong suốt mềm được tính bằng code, không vẽ bằng canvas** (`makeAlphaTexture`, `paintMarks`). WebKit (Safari, và Edge hay Chrome trên iPhone, iPad) dither gradient trên canvas; ở chỗ alpha gần bằng 0, bước un-premultiply khi nạp texture biến nhiễu đó thành chấm màu khắp sàn. Bóng tròn dưới chân và vết dưới xác được dựng từng pixel thành `DataTexture`. Chromium trên desktop không dither, nên lớp phủ mềm mới phải thử trên iPhone hoặc iPad.
- **Bóng và material cho Safari** (`fitShadowBox`, `NO_SHADOW_ON_TOUCH`): vùng bóng của mặt trời được tính lại mỗi khung theo phần sàn camera thấy (trong không gian nguồn sáng, có biên, làm tròn 40 đơn vị) thay vì hình vuông theo khoảng cách camera; trên màn hình cảm ứng, màn hình, laptop và thùng rác không đổ bóng thời gian thực; đồ còn nguyên dùng chung `bodyMat`, chỉ có bản riêng khi đang chớp sáng hoặc bị điện giật. Đồ đứng yên được vẽ từ các batch `InstancedMesh` theo model và theo ô, và được tách khỏi scene graph (`buildBatches`, `setBatched`); món đồ quay về mesh riêng khi có gì đó làm nó chuyển động, nên hiệu ứng riêng cho từng món sau này phải đưa nó ra khỏi batch (mở rộng điều kiện `idle` và chỗ thoát sớm trong `updateObject`). Số đo và lý do: [Hiệu năng](PERFORMANCE.vi.md#chế-độ-đẹp-trên-ipad-và-iphone-tháng-112026).

Three.js được chép sẵn vào `public/vendor/` (MIT, kèm giấy phép), không tải từ CDN. Muốn nâng cấp: `npm install three@<phiên bản> --save-dev` rồi chép `three.module.min.js` (thư mục `build`) cùng `BufferGeometryUtils.js` (từ `examples/jsm/utils`) vào `public/vendor/`, và `RoomEnvironment.js` (từ `examples/jsm/environments`) vào `public/vendor/jsm/environments/`.

Cần trình duyệt có WebGL. Điện thoại yếu có thể giật, màn hình cảm ứng mặc định dùng chế độ an toàn: tối đa 1,5 pixel cho mỗi CSS pixel, ánh sáng sàn tính sẵn và bóng tròn dưới chân, không render bóng thời gian thực. Lựa chọn chế độ cao đã lưu vẫn được áp dụng.

## Chỉnh map và đồ họa

Bố cục, cửa và tường dùng chung nằm trong `FLOOR_ROOMS` ở `lib/world.js`; đổi tên phòng chơi trong `ROOMS`. `rot`: 0 hướng nam, PI/2 đông, PI bắc, -PI/2 tây. Các zone sàn cùng độ cao chỉ được chạm cạnh, không chồng diện tích: sàn trùng nhau có thể chớp khi camera di chuyển ở cả hai mức đồ họa. Kiểm tra này nằm trong `test/world.js`. Biển tên phòng lơ lửng đã được bỏ khỏi props/renderer; tên phòng vẫn là metadata cho bố cục. Giữ ID và loại đồ vật ổn định vì state Redis được lưu theo ID. Khi đổi map, kiểm tra đường tới đồ vật, cửa đi được và vách kín; xem [ADR 0004](adr/0004-static-world.md).

Vai trò ở `public/roles.js` phải khớp `ROLE_IDS` trong `lib/world.js`. Mana nằm ở `MANA` trong `lib/realtime.js`.

Hai mức đồ họa vẽ thẳng ra màn hình, không dùng EffectComposer. Lý do và điều kiện xem xét lại: [ADR 0003](adr/0003-direct-rendering.md). Quy tắc viewport và kiểm tra điện thoại: [MOBILE.md](MOBILE.md).

## Kiểm tra renderer và hiệu năng mobile

Kiểm tra WebGL tách khỏi bộ test server, dùng Playwright ghim phiên bản trong dev dependency và Chromium. Dùng Node.js 20+ theo yêu cầu của dự án:

```bash
npx playwright install chromium
npm run test:renderer
```

Có thể dùng Chromium đã cài bằng `CHROMIUM_PATH=/path/to/chromium npm run test:renderer`. Fixture mặc định là màn hình cảm ứng; chạy thêm `RENDERER_TOUCH=0 npm run test:renderer` để kiểm tra cấu hình desktop. Test intercept module để đọc tài nguyên nội bộ, không đổi hành vi production. Nó kiểm tra safe/high, giải phóng shadow target, vật liệu dùng chung, geometry nhân vật/mini-boss, hiệu ứng điện, picking và nhiều lượt vào/rời. Phép đo tính cả shadow pass; SwiftShader không đại diện cho FPS iPhone.

Geometry rig người chơi được cấp riêng; `ownedMaterials` chỉ chứa material riêng của bóng tròn/vòng chọn. Cleanup dispose mỗi geometry riêng một lần, thêm material điện nếu có; không dispose body material hoặc pick material dùng chung. Nếu chuyển rig sang geometry cache chung sau này thì phải cập nhật ownership và test.

Xem [kết quả điều tra và kiểm tra máy thật](PERFORMANCE.vi.md), [ADR 0005](adr/0005-safe-mode-shadows.md). Capture/probe chẩn đoán ban đầu vẫn giữ local; regression test WebGL ở `test/renderer.cjs` đã nằm trong repo.

### Cú đập và độ phản hồi

`npm run test:impact` chơi bằng phím và chạm thật, trên giao diện desktop và điện thoại, và với hai người chơi qua đường truyền bị làm trễ. Test báo lỗi khi chữ nổi lệch khỏi mục tiêu ở bất kỳ khung nào nhìn thấy được, khi cú đập của chính mình phải chờ server hoặc hiện hai lần, khi cú đập lúc đang đi bị từ chối vì khoảng cách, khi một lần sửa vị trí đến muộn kéo người chơi lùi lại, khi người chơi khác đi đều mà hình lại giật, hoặc khi lần đập vỡ đầu tiên hay một góc nhìn mới phải biên dịch shader. `IMPACT_ROOT=/path/to/another/checkout` chạy test với một phiên bản khác.

Chữ nổi được đặt vị trí bằng thuộc tính CSS `translate` và nảy bằng `scale`. Đừng đặt vị trí bằng `transform: translate(...)` rồi animate `scale` trên cùng phần tử: `scale` áp dụng bên ngoài `transform`, nên nó co giãn cả khoảng cách từ góc màn hình.

### Safari và máy thật

Một số khác biệt chỉ có trên WebKit (ví dụ gradient canvas bị dither thành chấm màu trên iPad và iPhone) không hiện trong Chromium. Hai script mở game thật, vào phòng, chụp màn hình cách nhau một khoảng và in số lượt vẽ, không sửa trang chạy thật:

```bash
npx playwright install webkit
npm run look -- --device ipad --quality high
npm run look:device -- --device ipad
```

- `npm run look` (`scripts/look.cjs`) chạy WebKit headless (hoặc `--browser chromium`) với màn hình `ipad`, `iphone` hoặc `desktop` giả lập. Script in số lượt vẽ của pass chính và shadow pass, số tam giác và chế độ đồ họa. FPS là của máy Mac, nên so sánh lượt vẽ chứ không so FPS.
- `npm run look:device` (`scripts/look-device.cjs`) điều khiển Safari trên iPad hoặc iPhone đang cắm vào Mac qua `safaridriver`, in FPS và số lượt vẽ đo trên chính thiết bị (đếm bằng cách bọc lệnh WebGL từ phiên test). Cài đặt một lần trên thiết bị: Cài đặt → Ứng dụng → Safari → Nâng cao → bật Web Inspector và Remote Automation; cắm cáp dữ liệu thẳng vào Mac (thiết bị phải hiện ở thanh bên Finder; cáp chỉ sạc và một số dock không truyền dữ liệu, khi đó safaridriver báo thiết bị "could not be used"), tin cậy máy Mac và đảm bảo thiết bị truy cập được địa chỉ của Mac (không bắt buộc cùng Wi-Fi; nếu Mac có nhiều mạng thì truyền `--host <địa chỉ>`). Safari tự động bật `navigator.webdriver` nên cổng Home Screen cho phép vào phòng.

Cả hai lưu PNG vào `look-out/` (git bỏ qua; đổi bằng `--out`). Tùy chọn: `--quality high|low`, `--shots N`, `--every ms`, và `--smash 1` để đi từ sảnh vào khu bàn và đập liên tục (bằng phím như người chơi dùng bàn phím) trong lúc đo. `look:device` còn in thời gian script và lệnh vẽ mỗi khung cùng bảng điểm.

Kiểm tra nhắc xoay màn hình bằng `npm run test:orientation` sau khi cài Chromium như trên (hỗ trợ `CHROMIUM_PATH`). Test giữ HTML/CSS, logic game/viewport và WebSocket thật, chỉ stub WebGL; kiểm tra reload trước khi vào phòng, auto-rejoin, ngắt kết nối và API xoay/toàn màn hình bị từ chối. Xem [Mobile](MOBILE.md#orientation-regression-checks).

Kiểm tra vòng đời joystick bằng `npm run test:joystick` (Chromium/`CHROMIUM_PATH`), gồm cả ngón thứ hai bấm nút hành động khi đang giữ joystick. `npm run test:install` kiểm tra cổng Home Screen (điện thoại/máy tính bảng mở bằng tab chỉ thấy hướng dẫn cài, không có form vào phòng) trên iPhone/iPad (Safari và Edge)/Android/desktop giả lập. Game bỏ qua cổng với trình duyệt tự động (`navigator.webdriver`) để các bộ test cảm ứng khác vẫn vào phòng được; bộ test này tắt ngoại lệ đó. Test kết hợp touch thật trong Chromium và sự kiện bị mất được mô phỏng để kiểm tra hướng, giữ ngón, vừa đi vừa đánh, mất capture và focus chat. Đây không phải tái hiện chắc chắn lỗi Safari trên iPhone; xem [Mobile](MOBILE.md#joystick-recovery) và kiểm tra tiếp trên máy thật.

Kiểm tra lưới cài đặt bằng `npm run test:settings` (Chromium/`CHROMIUM_PATH`): bố cục các cặp nút, Gọi IT toàn hàng, listener/trạng thái được giữ và toolbar desktop. `SETTINGS_REAL_RENDERER=1` chạy smoke test có WebGL thật; xem [Mobile](MOBILE.md#settings-layout). Renderer test cũng đi camera qua ranh giới sàn cũ ở cả safe/high; kiểm tra máy thật khi di chuyển vẫn cần thiết.

Chỉnh chính sách IT trong `lib/object-respawn.js`: hệ số dùng chung cho RAM và Lua. `test/object-respawn.js` kiểm tra ví dụ/biên/tính đơn điệu; `test/shared.js` chạy cùng contract trên RAM/Redis, gồm bot, presence hết hạn, batch, thay đổi số người và tranh chấp hai client Redis. Chạy `npm run test:redis`; `RESPAWN_MS` dương vẫn giữ chế độ cố định để test nhanh.

## Kiểm thử điểm và chat

`npm run test:scores` (`scripts/test-scores.sh`, podman hoặc docker) dựng Postgres 16 và Redis 7 dùng-một-lần rồi chạy `test/scores.js` trên cả store RAM lẫn Redis: mọi nguồn thưởng theo phần mười, mất ack và hai worker đồng thời, nửa đêm với đồng hồ giả và sync trễ, chuyển điểm khách khi còn sự kiện chờ và sự kiện đến muộn, đồng hạng/đổi tên, hàng đợi đầy, Redis mất dữ liệu và phòng hết TTL, Postgres lỗi/phục hồi và thời gian giữ, chat idempotent/phân trang/lọc 24 giờ, cùng một lượt WebSocket thật (dòng BXH, chat ack/lỗi/lịch sử, không lộ id nội bộ). Test không bao giờ đọc `DATABASE_URL`/`REDIS_URL`. `npm test` và `npm run test:redis` phủ các script Lua qua contract của store và bộ test gameplay.

## Kiểm thử identity

Dùng Node 20+ (đã kiểm tra Node 24). Chạy `npm run test:identity` với Postgres/Redis bỏ đi, migration và Google OIDC mock qua Auth.js. Runner không đọc URL database production. Xem [kiểm thử identity](IDENTITY.vi.md#kiểm-thử-và-phần-cần-xác-minh-live); mock không xác minh Google/Neon thật. Dùng `CHROMIUM_PATH` với browser đã cài như hướng dẫn trên.

Trên máy cloud hạn chế tài nguyên, `TEST_WAIT_FACTOR=3 npm test` (hoặc `TEST_WAIT_FACTOR=3 npm run test:redis`) chỉ tăng thời gian chờ kết quả mạng/join trong helper. Không đổi cooldown game, assertion phủ định hay timing mặc định của test.

Schema tự khởi tạo khi dùng DB hồ sơ lần đầu. `test:identity` kiểm tra các instance chạy đồng thời, khởi động lại giữ nguyên dữ liệu và rollback/retry transaction. Lệnh tùy chọn `npm run db:migrate` dùng `MIGRATION_DATABASE_URL` hoặc `DATABASE_URL`; test chỉ dùng DB bỏ đi.

Bộ browser test account kiểm tra cột ngang laptop/cảm ứng, gửi Google login, màu số online và một nút chính tạo/sửa/vào phòng. `test/actor-collision.js` kiểm tra thân actor chia bước, trượt, tránh xuyên tường, NPC trung lập tránh người và đi qua trước/sau boss chết bằng WebSocket thật; được chạy trong `npm test`.

Nhân vật đã lưu hiển thị dạng thông tin chỉ đọc; chế độ sửa mới hiện form. Browser test account kiểm tra viền focus nằm trọn trong ô, chọn giới tính bằng bàn phím/con trỏ, trả focus khi hủy và radio native được ẩn trong lúc chờ lưu.


`test/office-patrol.js` nằm trong `npm test`/`npm run test:redis`: kiểm tra giới hạn hỗ trợ tủ/reset/hồi sinh/bounty, điện phân số, đường boss đi/về, chọn mục tiêu mini, bot ngụy trang, fence version/lease, trừ máu qua WebSocket thật và sự kiện/reconnect/chuyển runner giữa instance Redis. `CHROMIUM_PATH=/path/to/chromium npm run test:office-ui` kiểm tra tia điện WebGL thật và banner không tương tác dưới header trên desktop/mobile.


`CHROMIUM_PATH=/path/to/chromium npm run test:minimap` kiểm tra kích thước khi HUD ẩn, auto-rejoin, resize và map/chat/joystick không đè nhau. `npm run test:mobile-safe-area` mô phỏng inset camera/thanh điều hướng và lỗi chiều cao cũ; preview safe area với WebGL thật nằm trong `npm run test:office-ui`. Xem [Mobile](MOBILE.md#safe-areas-and-rotation-previews) để tra nguồn và kiểm tra trên máy thật.


`npm run test:mobile-chat` (Chromium/`CHROMIUM_PATH`) kiểm tra chat mobile cố định, tin dài xuống dòng và thao tác chạm không đổi kích thước; `CHAT_REAL_RENDERER=1` chụp bố cục ở cỡ Pro Max bằng WebGL thật. Xem [bố cục chat mobile](MOBILE.md#mobile-chat-layout) để tra thao tác và giới hạn kiểm tra máy thật.

## Kiểm tra dân số, tìm đường và bản đồ

`test/shared.js` kiểm tra ngưỡng người thật riêng trên memory/Redis, thời gian giữ/ngắt ngưỡng, tăng máu đồng thời với đánh, đổi runner, damage ulti/tủ theo phần trăm, giữ mốc rắn, reconnect, hồi sinh và truyền HP giữa hai server đang chạy. `test/miniboss.js` kiểm tra đi chéo đúng tốc độ và đủ khoảng trống cho thân qua tường/nội thất. Phòng kín có một cửa định sẵn; khu làm việc được khai báo mở. Test kiểm tra vách phòng kín ngoài cửa, cửa đi được, tới được đồ vật và zone sàn không chồng nhau; giữ ID/loại đồ vật đã lưu khi sửa.

`npm run test:minimap` kiểm tra chạm mở/đóng, desktop giữ Tab khi chạy, thả phím/mất focus thì đóng, không bắt phím lúc nhập, radar tròn, người chơi ở tâm, mép mờ dần, cắt boss xa khỏi mini map, giữ chức năng M và cập nhật HP sai thứ tự. `RENDERER_TOUCH=0 npm run test:renderer` cùng lượt touch mặc định kiểm tra đề từ mini boss chỉ ở desktop và thu hồi tài nguyên. Đây là kiểm tra trình duyệt/WebGL phần mềm, không phải đo hiệu năng thiết bị thật.

Tạo lại toàn cảnh README và sơ đồ bằng `CHROMIUM_PATH=/path/to/chromium node scripts/capture-office.cjs`. Script phục vụ world/renderer hiện tại với góc camera chỉ dùng khi chụp; không đổi giới hạn camera hay spawn trong game. Xem cả `artifacts/map-ingame.png` và `artifacts/map-overview.png` trước khi commit. Toàn cảnh là hình dựng từ game; tên phòng trên sơ đồ là chú thích chỉnh sửa.

## Âm thanh

`public/audio.js` trộn sample va chạm Kenney CC0 theo vật liệu với hiệu ứng vũ khí tổng hợp. 27 file WAV PCM mono trong `public/assets/audio/` chỉ tải/giải mã sau thao tác bật âm; nếu sample không tải được thì dùng âm tổng hợp ngắn, không chờ để chơi. Nguồn âm được dọn khi kết thúc; tắt âm dừng cả nguồn đang phát/đã lên lịch. Tối đa 24 lớp cùng lúc; âm lượng giảm theo bình phương khoảng cách và về 0 ở 1.000 đơn vị. Compressor chung và tầng chặn đỉnh mềm xử lý các cú trùng nhau; âm gần có thể thay lớp âm xa nhỏ hơn. VKL lấy đà thường không phát tiếng; chiêu đặc biệt giữ tín hiệu ngắn. Va chạm, vỡ đồ, boss ra đòn và boss ngã có âm riêng. Đòn boss trúng người là cú đấm nặng của Kenney trên nền tiếng thịch nhẹ, không có tiếng kim loại. Trong đợt đi tuần, `audio.music(level)` phát vòng nhạc căng thẳng tổng hợp bằng Web Audio (không tải bản nhạc, không cần giấy phép): mức 1 là bass nhịp tim lúc báo trước, mức 2 là cả vòng nhạc lúc săn, 0 cho nhỏ dần; tắt tiếng thì im.

Chạy `npm run test:audio` với Chromium/`CHROMIUM_PATH`: tải sau thao tác, giải mã mọi WAV, báo đòn thường/đặc biệt, tắt âm, render offline vật liệu/người, giới hạn đỉnh khi đông và im lặng ở xa. Test không đánh giá được cảm giác lực hoặc cân bằng loa thật; nghe thử đập gỗ/kim loại/kính liên tục, phá đồ, đánh boss và room đông trên loa iPad lẫn tai nghe. Nguồn sample, cách chuyển đổi và giấy phép CC0 gốc nằm cạnh WAV.


## Bố cục văn phòng mở

Mặt bằng được vẽ đúng tỉ lệ (`LAYOUT_SCALE` là 1). Khu làm việc có metadata mở (`WEST WORKSPACE`, `EAST WORKSPACE`) sẽ không sinh vách ngăn; các phòng họp/server/WC kín vẫn có tường chung và cửa. Chỗ ngồi workspace lấy từ `islands()` (bàn đảo sáu chỗ, hai màn hình tay đỡ); chỉ bàn giám đốc giữ một màn hình. Đồ mới nối vào cuối; `test/world.js` fingerprint ID và loại của mọi món có trước bố cục hiện tại, nên vị trí có thể đổi nhưng danh tính thì không. `serverPoint` dùng tọa độ cục bộ trong `SERVER_ROOM`; rack, tuần tra boss và điểm kéo đấu cùng dùng gốc đó. `WORLD.duelDoor` đưa cửa phòng server thật (kèm trục) cho renderer, khoảng sân của boss và việc đẩy người ra khi đấu; `WORLD.bannerX` đặt banner tường bắc trong town hall. Không ghi cứng tọa độ cửa. Khi sửa, kiểm tra đường tới mọi món đồ, cửa kín, sàn không chồng nhau, tuần tra/truy đuổi boss, di chuyển/reconnect khi bị bắt đấu và toàn bộ test Redis.

Phát PCM giữ envelope tự nhiên, chỉ fade 12 ms cuối. Lớp bản ghi kính vỡ/gỗ gãy/kim loại va chạm phân biệt phá hủy với cú đập thường. Boss có bus ưu tiên và tạm hạ tiếng đập thường; mini-boss dùng lớp slam nhẹ hơn. Tầng chặn đỉnh chung vẫn chống clipping và giới hạn 24 lớp. `test:audio` còn đo năng lượng đuôi vỡ và phân biệt boss/đánh người; đây là hồi quy kỹ thuật, không chứng minh cảm giác lực. Thông báo CC0 liệt kê trang tác giả và cách chuyển đổi. Tham khảo thiết kế: [đội âm thanh God of War](https://www.asoundeffect.com/god-of-war-sound/), [đội Rovio](https://www.asoundeffect.com/angry-birds-journey-game-audio/). Không chép âm từ các game đó.
