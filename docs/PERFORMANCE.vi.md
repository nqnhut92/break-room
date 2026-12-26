# Điều tra giật trên mobile

[English](PERFORMANCE.md) · Tiếng Việt · [Tài liệu](README.md)

Điều tra ban đầu ngày 2026-11-04 trên runtime revision `dcbcb33`. Các phát hiện/bảng baseline bên dưới mô tả phiên bản đó. Bản sửa hiện tại nằm ở phần tiếp theo; vấn đề iPhone 17 Pro Max vẫn cần kiểm tra trên máy thật.

## Bản sửa để thử trên thiết bị

Hiện tượng giật đã được báo cáo ngay từ phiên mới. Thiếu cleanup sau nhiều lượt vào/rời **không giải thích được riêng trường hợp đó**; đây là lỗi tài nguyên độc lập. Bản sửa xử lý cả cleanup và tải bóng có ngay từ frame đầu:

- Safe mode tắt shadow pass thời gian thực, giữ bóng tròn dưới chân. High mode giữ bóng thời gian thực (1024 trên cảm ứng, 2048 desktop), có thể bật lại bằng nút ✨. Lựa chọn đã lưu không bị reset.
- Chuyển sang safe mode giải phóng shadow target; chuyển lại high tạo lại đúng cách.
- Khi gỡ nhân vật/mini-boss, dispose geometry riêng và material bóng tròn/vòng chọn/điện, giữ material dùng chung.

[Regression test WebGL](../test/renderer.cjs) kiểm tra cleanup thực tế, không chèn patch sửa hành vi. Ở fixture cảm ứng có một người đội phụ kiện dev, safe là **52 draw calls / 27.140 tam giác**, high là **304 / 813.964**, tính cả bóng. Qua tám lượt vào/rời, geometry giữ **92 → 92**. Fixture khác baseline cũ một phụ kiện, vì vậy so safe/high trong cùng lượt này thay vì trừ số giữa hai fixture.

Lượt kiểm tra cleanup/bóng ban đầu hoàn tất **17 checks** trên mỗi cấu hình cảm ứng và desktop, không có page error hay WebGL error; việc chuyển high/safe cũng không giữ lại shadow texture.

Đây là giảm tải gửi hình học đo trên SwiftShader, chưa phải cải thiện FPS đã đo trên iPhone. Xem [ADR 0005](adr/0005-safe-mode-shadows.md) và [cách chạy test](DEVELOPMENT.vi.md#kiểm-tra-renderer-và-hiệu-năng-mobile). Các đề xuất còn lại phía dưới vẫn chưa triển khai.

## Vạch chớp khi di chuyển

Báo cáo tiếp theo từ iPhone cho biết cả safe/high đã hết lag nhưng xuất hiện vạch ngang chớp khi di chuyển. Kiểm tra map phát hiện hai zone hành lang chồng sàn sảnh tại `y=1420..1460`, phủ tổng `x=0..2880`; chúng đều được vẽ ở cùng độ cao. Đây là lỗi coplanar/z-fighting cụ thể trong layout, dùng chung ở cả hai chế độ; chưa phải tái hiện trực tiếp dấu vạch trên GPU iPhone.

Bản sửa bắt đầu sàn sảnh ở `y=1460`, chỉ tiếp giáp cạnh hành lang, giữ tối ưu bóng hiện tại. `test/world.js` kiểm tra mọi cặp zone không chồng diện tích; renderer test đi camera qua khu này ở safe/high. Đồng thời bỏ biển tên phòng lơ lửng khỏi thiết kế. Cần xác nhận lại vạch chớp trên máy thật trong lúc di chuyển, không suy ra từ ảnh tĩnh. Lượt regression renderer cảm ứng mới nhất qua 18 checks, có 50 draw calls ở safe và 302 ở high, geometry giữ ổn định ở 90; bỏ biển tên làm số mesh nhìn thấy khác lượt trước.

## Kết luận hiện tại

Chưa có bằng chứng iPhone thiếu RAM. Có bằng chứng local cho hai vấn đề: tải render bóng và tài nguyên WebGL chưa được giải phóng khi người chơi rời phòng. Chúng có thể xuất hiện cùng việc máy nóng, lịch chạy frame của Safari hoặc chế độ đồ họa cao được lưu từ lần trước.

1. **Chế độ an toàn vẫn render bóng thời gian thực khá nặng.** Cùng một góc ở sảnh, tắt bóng giảm từ 302 xuống 51 draw calls, từ 813.404 xuống 26.860 tam giác. `setQuality('low')` chỉ giảm độ phân giải shadow map, vẫn giữ đối tượng đổ bóng và vùng shadow rộng bám camera. Giảm độ phân giải không tự giảm chi phí gửi hình học.
2. **Geometry của nhân vật rời phòng chưa được giải phóng.** `disposePlayer()` gỡ group/label nhưng chỉ dispose pick proxy và tài nguyên điện. Sau khi đám đông rời đi, bộ đếm geometry vẫn cao; tám lượt vào/rời tiếp theo tăng mười geometry mỗi lượt, kể cả sau khi ép JS GC. Bản cleanup chỉ chèn trong response chẩn đoán giữ bộ đếm ổn định.
3. **Chế độ cao đã lưu có thể nhân tải pixel trên điện thoại.** `public/game.js` đọc `br-gfx2` thay vì luôn dùng mặc định cảm ứng. Với DPR 3 của probe, high render ở DPR 2, low ở DPR 1: canvas high gấp bốn số pixel. Cả hai vẫn dùng antialiasing của context. Báo cáo phiên chơi chưa ghi lại chế độ đồ họa đang bật.
4. **Đông nhân vật làm tăng tải rõ rệt.** Cảnh mô phỏng 20 người/40 rắn gửi 823 draw calls và 1.396.808 tam giác, tính cả bóng. Mỗi người dựng geometry riêng. Frustum culling không loại bỏ hết việc duyệt scene, cập nhật từng món và render bóng ngoài khung nhìn.

## Bằng chứng và phạm vi đo

Probe local dùng `createScene3D` và map thật, state mô phỏng, camera cố định tại sảnh, viewport cảm ứng 956×440 CSS pixel và DPR 3. Nó chạy Chromium headless với SwiftShader bằng phần mềm, không phải Safari/iPhone. Không chạy mạng, input, HUD hay âm thanh của game. Các số dưới đây không phải FPS, thời gian GPU hay dung lượng RAM của iPhone.

Bộ đếm reset một lần trước mỗi frame, đặt `renderer.info.autoReset = false` để tính cả shadow pass. Cơ chế tự reset của bản three.js trong repo xảy ra sau render bóng nên sẽ che mất phần tải này. Bảng là số đếm ổn định sau bốn frame chẩn đoán mỗi trường hợp, không phải trung bình thời gian.

| Cảnh mô phỏng | Pixel canvas | Draw calls, gồm bóng | Tam giác, gồm bóng |
| --- | ---: | ---: | ---: |
| Low, một người | 420.640 | 302 | 813.404 |
| Low, cùng góc, tắt bóng | 420.640 | 51 | 26.860 |
| Low, DPR 0,75 | 236.610 | 302 | 813.404 |
| High, một người | 1.682.560 | 302 | 813.404 |
| Low, 20 người + 40 rắn | 420.640 | 823 | 1.396.808 |
| Cùng đám đông + mảnh vỡ/bụi/tia lửa | 420.640 | 833 | 1.398.266 |

Tắt bóng giảm khoảng 83% draw calls và 97% số tam giác gửi đi ở góc này; không suy ra cùng tỷ lệ giảm thời gian GPU hay tăng FPS. DPR 0,75 giảm khoảng 44% pixel nhưng không giảm hình học. Số pixel canvas không tính texture shadow map hay bộ đệm multisample.

| Mốc kiểm tra vòng đời | Renderer hiện tại: geometry đã upload | Bản đối chứng dispose geometry |
| --- | ---: | ---: |
| Ban đầu, một người | 91 | 91 |
| Sau khi đám đông rời và hiệu ứng hết | 284 | 94 |
| Sau tám lượt vào/rời nữa | 364 | 94 |
| Sau ép JS GC và render lại | 364 | 94 |

Ba geometry tăng thêm trong bản đối chứng là cache dùng chung cho hình rắn/proxy/thanh máu được tạo khi chạy cảnh đám đông. Sau khi đám đông rời, cả hai bản đều quay về khoảng 18,1 MiB **mảng thuộc tính/index geometry còn được scene tham chiếu**; con số này không tính texture, buffer driver, framebuffer hay bộ nhớ khác của tiến trình. `renderer.info.memory` đếm tài nguyên, không đo byte. JS heap ổn định vì vậy chưa đủ để loại trừ thiếu dispose tài nguyên WebGL.

Dữ liệu gốc và script chẩn đoán hiện giữ local, chưa phát hành trong repo. Capture gồm `mobile-probe.json` và `mobile-probe.cpuprofile` cho bản hiện tại và bản đối chứng cleanup.

Cả hai lượt đo hoàn tất, không có page error. CPU profile chứa cả đổi chất lượng, dựng rig và render thủ công; không dùng các hotspot gộp làm tỷ lệ CPU khi chơi ổn định. Bảng trên ghi lại các bộ đếm; kế hoạch bên dưới mô tả cách xác nhận độc lập trên máy thật.

## Thứ tự xử lý đề xuất

| Ưu tiên | Thay đổi | Kiểm tra / đánh đổi |
| --- | --- | --- |
| P0 (đã sửa, chờ kiểm tra thiết bị) | Dispose geometry riêng của người chơi và material riêng của bóng tròn/vòng chọn khi gỡ rig. Quản lý ownership và tránh dispose lặp; không dispose body material, model cache hay geometry rắn đang dùng chung. | Bản sửa thật phải giữ tài nguyên ổn định sau teardown đám đông và nhiều lượt vào/rời. Kiểm tra người vào lại, phụ kiện vai trò, điện và người mới không mất hình. Patch đối chứng mới chỉ xác nhận geometry, chưa phải cleanup production đầy đủ. |
| P1 (đã tắt bóng thời gian thực ở safe mode) | Làm bóng ở chế độ an toàn nhẹ hơn: so sánh tắt bóng thời gian thực, giữ bóng tròn dưới chân; sau đó thử chỉ nhân vật đổ bóng hoặc thu vùng shadow nếu cần giữ chất hình. Chế độ cao vẫn có sẵn. | Đo cùng góc/cùng cảnh trên iPhone; kiểm tra chiều sâu, bóng khi di chuyển và mép phòng. Không thêm composer, theo ADR 0003. |
| P1 | Thêm overlay/cờ chẩn đoán tuỳ chọn: chất lượng/DPR thực tế, phân vị khoảng cách frame, long task nếu hỗ trợ, draw/triangle gồm bóng và bộ đếm resource. | Xác định high đã lưu hay không, giật gắn với render, GC, warmup hay snapshot mạng. UI bình thường không mang chi tiết chẩn đoán. Safari thiếu một số API bộ nhớ/long task của Chromium nên phải kiểm tra hỗ trợ. |
| P2 | Thử DPR 0,85/0,75 ở chế độ an toàn; chỉ thêm điều chỉnh tự động chậm, có giới hạn sau khi đo. | Giảm pixel nhưng không giảm hình học. So độ nét, nhịp frame dài hạn; giữ nguyên layout viewport và ánh xạ cử chỉ. |
| P2 | Giảm độ chi tiết nhân vật xa, dùng chung geometry bất biến và giảm cập nhật ngoài màn hình. Đồ đạc đứng yên đã được instancing (xem [Chế độ đẹp trên iPad và iPhone](#chế-độ-đẹp-trên-ipad-và-iphone-tháng-112026)). | Profile cảnh đông trước. Giữ nhắm đánh, phụ kiện, picking, điện và ownership tài nguyên đúng; không ẩn nhầm đối tượng còn cần cho bóng/hiệu ứng. |
| P3 | Cache cập nhật HUD/đồ vật không đổi và chia vùng truy vấn di chuyển/chọn mục tiêu nếu trace CPU chỉ ra chúng. Chỉ điều tra MSAA khi chi phí pixel/buffer vẫn trội. | Chưa phải nguyên nhân đo được trong lượt này. Đổi MSAA có thể phải tạo lại renderer và kiểm tra rộng hơn. |

Nên làm P0 và đối chứng P1 trước khi viết lại renderer. Cleanup nhắm tới phiên chơi dài; bóng nặng có thể ảnh hưởng ngay phiên mới. Không tự xoá lựa chọn đồ họa đã lưu của người chơi.

## Chế độ đẹp trên iPad và iPhone (tháng 11/2026)

Đo bằng một overlay đo frame time tạm thời (đã gỡ) trên iPad Pro M4 11 inch (bộ đệm vẽ 2420×1572) và iPhone chip A19 Pro, Safari, chế độ đẹp, đứng ở sảnh. Logic game, cập nhật cảnh và nhãn cộng lại khoảng 2 ms; gần như cả khung hình là `renderer.render`, mà trên Safari hàm này chờ GPU.

| iPad, chế độ đẹp | render | FPS |
|---|---|---|
| Trước khi sửa | 17,1 ms | 35 |
| Pixel ratio 1,5 thay vì 2 | 17,0 ms | 36 |
| Bóng PCF thay vì PCFSoft | 18,1 ms | 34 |
| Không có environment map | 16,5 ms | 37 |
| Không có bóng thời gian thực | 10,8 ms | 53 |
| Vùng bóng ôm theo khung nhìn, màn hình/laptop/thùng rác không đổ bóng trên cảm ứng | 12,5 ms | 42 |
| …và đồ còn nguyên dùng chung một material | 11,6 ms | 48 |

Vậy chỗ tốn không phải số điểm ảnh mà là lượt vẽ bóng: vùng bóng là hình vuông tính theo khoảng cách camera, rộng 5400 đơn vị khi zoom xa, và vẽ 726 draw call, 2,2 triệu tam giác (đếm trong renderer headless; `renderer.info` không gồm lượt vẽ bóng vì three.js đặt lại bộ đếm sau lượt đó) so với 327 cho hình chính. Giờ vùng bóng ôm theo phần sàn camera thấy, tính trong không gian của nguồn sáng, cộng biên 220 đơn vị, còn 488 draw ở góc nhìn đó; trên màn hình cảm ứng, 393 màn hình, laptop và thùng rác không đổ bóng thời gian thực (thùng rác vẫn có vệt bóng tiếp xúc), còn 215. Trước đây mỗi món đồ còn mang một bản sao material riêng nên mỗi draw call phải gửi lại uniform; giờ chúng dùng chung `bodyMat` và chỉ có bản riêng khi đang hư hại, chớp sáng hoặc bị điện giật. Lúc đó khu làm việc (khoảng 600 draw) vẫn chỉ khoảng 37 FPS trên iPad khi đang đập.

Giờ đồ đạc còn nguyên được gộp (`buildBatches`, `setBatched`): mỗi model trong mỗi ô 600 đơn vị có một `InstancedMesh` chứa mọi bản đang yên của thân, màn hình sáng và quầng sáng màn hình. Món đồ tự vẽ mesh riêng trở lại khi đang bị đánh, chớp sáng, rung, bị điện giật, rơi, nảy hoặc vỡ. Món đã gộp cũng được tách khỏi scene graph: thời gian script mỗi khung trước đó chủ yếu là three.js duyệt và nhân lại ma trận của khoảng 1000 nhóm đồ đạc đứng yên bên trong `renderer.render`. Đo bằng `npm run look:device` (xem [Phát triển](DEVELOPMENT.vi.md#safari-và-máy-thật)) trên cùng iPad, Safari, góc nhìn sảnh; Safari khi bị điều khiển tự động bị giới hạn 60 FPS:

| iPad, sảnh | draw | draw bóng | script ms/khung | FPS |
|---|---|---|---|---|
| Đẹp, trước khi gộp | 333 | 222 | 10,5 | 51 |
| Đẹp, đã gộp, đồ vẫn nằm trong scene graph | 152 | 79 | 10,5 | 51–53 |
| Đẹp, đã gộp và tách khỏi scene graph (ô 600) | 157 | 86 | 6,2 | 60 |
| Tiết kiệm, trước khi gộp | 126 | 0 | 8,3 | 60 |
| Tiết kiệm, đã gộp và tách | 122 | 0 | 5,6 | 60 |

Bản thân lệnh draw chỉ tốn khoảng 0,2 ms mỗi khung, và tỉ lệ điểm ảnh 1,5 thay cho 2 chỉ thêm 2 FPS, nên phần còn lại là duyệt scene chứ không phải GPU. Kích thước ô là đánh đổi giữa số draw và số bản ngoài màn hình vẫn bị vẽ: trong góc nhìn điện thoại headless của `test:renderer`, chế độ tiết kiệm tăng từ 288 nghìn tam giác trước khi gộp lên 684 nghìn với ô 600 (1,1 triệu với ô 900, mà trên iPad ô 900 cũng tốn thời gian script ngang ô 600; ô 300 tốn 7,7 ms). Khi đang đập ở khu làm việc (`npm run look:device -- --smash 1`, cùng iPad, chế độ đẹp), bản trước khi gộp chạy 42–44 FPS với 564–623 draw, 167–188 draw bóng và 15 ms script mỗi khung; bản đã gộp giữ 60 FPS với 162–217 draw, 72–91 draw bóng và 6–8 ms. Tốc độ đập bị giới hạn bởi mana và điểm xuất hiện là ngẫu nhiên, nên có lần chạy dừng ở lối đi không có gì trong tầm; script in bảng điểm để phân biệt những lần đó.

## Làm mới văn phòng (tháng 12/2026)

So với revision `724a35c` trên Chromium headless, máy Apple M4 Pro (ANGLE Metal), khung 844×390 ở DPR 3 có giả lập cảm ứng, cùng camera và cùng đồ đạc ở hai bản. Số draw và tam giác tính cả shadow pass. Thời gian là trung vị của một khung, gồm script và GPU.

Safe mode, mặc định trên màn hình cảm ứng:

| Draw / tam giác | Trước | Sau |
| --- | --- | --- |
| Góc rộng | 234 / 916k | 173 / 291k |
| Khu làm việc | 96 / 462k | 73 / 143k |
| Khu làm việc đã bị đập | 153 / 508k | 134 / 159k |
| Nhóm nhân vật | 188 / 572k | 90 / 198k |
| Đánh sếp | 90 / 83k | 47 / 39k |
| Sảnh | 101 / 537k | 85 / 154k |

Một khung ở safe mode mất 0,8–1,3 ms so với 1,3–1,9 ms trước đây, dù hình giờ là 1266×585 pixel thay vì 844×390.

High mode (cả hai đều 1688×780). Số draw và tam giác là của khung có cập nhật bóng, giờ chỉ diễn ra cách một khung:

| Draw / tam giác; thời gian | Trước | Sau |
| --- | --- | --- |
| Góc rộng | 397 / 1,83M; 4,6 ms | 264 / 577k; 2,0 ms |
| Khu làm việc | 165 / 951k; 2,7 ms | 113 / 296k; 1,3 ms |
| Khu làm việc đã bị đập | 238 / 997k; 3,5 ms | 186 / 312k; 1,6 ms |
| Nhóm nhân vật | 311 / 1,07M; 3,4 ms | 138 / 379k; 1,3 ms |
| Đánh sếp | 159 / 344k; 2,2 ms | 77 / 120k; 1,1 ms |
| Sảnh | 157 / 1,03M; 2,7 ms | 125 / 302k; 1,3 ms |

Số khung vẽ mỗi giây trên điện thoại giả lập, đếm trong ván hai người: 60 khi có chuyển động, 30 sau một giây đứng yên, 0 khi hiện lời nhắc xoay máy. Trình duyệt dừng vòng lặp khi trang bị ẩn. Texture sàn giảm từ 0,69 xuống 0,37 MB; script chính và stylesheet tăng từ 111 lên 130 KB (gzip).

Các số này cho thấy mỗi khung ít việc hơn. Chúng **không** cho biết nhiệt độ, pin hay FPS duy trì trên điện thoại: hãy dùng [kế hoạch nghiệm thu](#kiểm-tra-trên-iphone). Quyết định: [ADR 0013](adr/0013-office-art-pipeline.md).

### Khựng hình và cú đập trễ sau khi làm mới

Đo trên Apple M4 Pro bằng Chromium headless với GPU thật (ANGLE Metal), cùng vị trí và thao tác, có chương trình khác đang chạy. "Điện thoại" là màn hình cảm ứng giả lập 844×390 với CPU bị làm chậm bốn lần, không phải điện thoại thật.

| | Trước khi làm mới | Bản làm mới | Hiện tại |
| --- | --- | --- | --- |
| Chữ nổi, lệch xa nhất khỏi mục tiêu trong một khung nhìn thấy được (desktop / điện thoại) | 0 / 0 px | 495 / 267 px | 0 / 0 px |
| Số shader phải biên dịch trong mười giây chơi (desktop / điện thoại) | 3 / 3 | 5 / 6 | 0 / 0 |
| Thời gian script lâu nhất trong một khung, desktop | 14 ms | 17–20 ms | 6–7 ms |
| Thời gian script lâu nhất trong một khung, điện thoại | 24 ms | 34–137 ms | 21–23 ms |

Khi bộ nhớ đệm shader còn trống, chỉ một material lần đầu nhìn thấy đã làm hình đứng 45–172 ms. Giờ cả cảnh được biên dịch một lần sau khi dựng xong văn phòng, dù đã nhìn thấy hay chưa.

Trên server cô lập với độ trễ khứ hồi 110 ms, cú đập của chính mình hiện sau 115 ms (trung vị; tới 590 ms khi đường truyền còn bị nghẽn) và 7 trên 32 cú đập lúc đang đi bị từ chối, vì server vẫn giữ vị trí cũ hơn. Giờ cú đập hiện ngay trong cùng khung và không cú nào bị từ chối vì khoảng cách. Khi đường truyền nghẽn, các cú đập vẫn có thể đến dồn trong giới hạn 180 ms của server và bị bỏ qua; giới hạn đó là luật chơi nên được giữ nguyên. Trong một lượt đo có nghẽn vẫn có một cú bị từ chối vì khoảng cách.

Người chơi khác từng giật theo mỗi lần cập nhật vị trí, mười lần một giây: đồng nghiệp đi với tốc độ 420 được vẽ ở tốc độ từ 37 đến 781 (p5–p95). Giờ họ lướt đều và đến nơi đúng lúc vị trí tiếp theo sắp tới: 211 đến 534. Hiện tượng này đã có từ trước khi làm mới.

Server tự host trả lời trong 1–2 ms, gồm cả Redis. Phần còn lại của thời gian khứ hồi thuộc về đường truyền: hãy đo riêng server trực tiếp, edge (`/cdn-cgi/trace`) và toàn tuyến trước khi kết luận nguyên nhân.

## Kiểm tra trên iPhone

Dùng iPhone 17 Pro Max để có lượt đo tương đương với Safari và app Home Screen; ghi viewport, OS/browser, chất lượng, DPR và nhịp frame thực tế. Đổi từng yếu tố, bắt đầu khi máy mát, giữ nguyên Low Power Mode/độ sáng; lặp sau 10–15 phút để phân biệt ảnh hưởng nhiệt. Đây là kế hoạch kiểm tra, chưa phải các lượt đã chạy.

- So safe/high, bật/tắt bóng và DPR 1/0,75 ở cùng góc. Thử sảnh yên tĩnh, đi liên tục, cú đập đầu, đập liên tục, VKL/rắn và đám đông thực tế. Phân biệt kéo giật vị trí do mạng với frame bị nghẽn tại máy.
- Ghi khoảng cách frame p50/p95/p99, stall >50 ms, JS/GC timeline, thời gian GPU nếu hỗ trợ và resource. Dùng Safari Web Inspector để xem allocation và dấu hiệu áp lực bộ nhớ nếu có. Màn hình 120 Hz không có nghĩa đã đo được 120 FPS.
- Mục tiêu ban đầu đề xuất: 60 FPS ổn định khi được hỗ trợ; khoảng cách frame p95 không quá 20 ms, p99 không quá 33,3 ms ở cảnh đại diện có kiểm soát sau warmup. Báo rõ nếu chưa đạt.
- Lặp vào/rời và hiệu ứng: tài nguyên phải ổn định, không tăng tuyến tính. Không mất mesh, context hay bị reload. Lặp kiểm tra xoay gốc, joystick double tap, bàn phím/chat và pinch trong [Mobile](MOBILE.md).

Thiếu RAM vẫn là giả thuyết cho đến khi có dấu hiệu memory pressure/context loss/reload hoặc allocation thật. Thông số tổng RAM của điện thoại không tự cho biết ngân sách của browser hay giải thích được một frame giật.
