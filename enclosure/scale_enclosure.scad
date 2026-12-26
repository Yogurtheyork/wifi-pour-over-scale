// Wi-Fi 手沖咖啡秤 外殼 v0.7.1（第14組）— OpenSCAD 參數化模型
//
// 參考開源電子秤常見做法（SparkFun HX711 指南的 "Z" 型安裝；MakerWorld 的 ESP32+HX711 WiFi 秤外殼：
// 下方 M5、上方 M4 鎖荷重元，電路板放在不會動的底座，USB 從側面開孔）。
//
// v0.6.2：底板開六角減重孔。三層（v0.6.1：只用手上的 M5×25、M4×25；塑膠孔全部是印出來的螺紋；不用螺帽）：
//   1. 上板 top   ：秤盤＋托架一體，表面無孔。M4×25 從荷重元下方往上鎖，穿出的螺紋當螺柱，上板盲孔套上去
//   2. 固定板 mid ：X 型，中心撐荷重元左端（固定端，M5×25 從下往上鎖進荷重元）。
//                  四個角：M4×25 從下板底面（腳墊下的沉頭孔）往上穿過腳柱，鎖進固定板「印出來的 M4 螺紋」盲孔
//   3. 下板 bottom：底殼，4 根腳柱正下方是腳墊；ESP32、HX711 放在 X 臂之間，USB 從右側開孔
//   過載止擋：固定板上 4 根印死的柱子，頂端離上板 1.2 mm
//   分件版接縫：M5×25 自攻（左邊穿孔、右邊自攻孔）
// 力的路徑：上板 → 荷重元 → X 型固定板 → 腳柱 → 腳墊 → 桌面
//
// 輸出：openscad -D 'part="top"' -o top.stl scale_enclosure.scad
// part = assembly | exploded | top | top_left | top_right | mid | bottom | bottom_left | bottom_right

part = "assembly";
$fn = 48;
eps = 0.01;

// ---------- 外型 ----------
W = 200; D = 150; R = 12;
skirt_t = 1.6; skirt_gap = 1.5;   // v0.6 減薄：裙邊 2 → 1.6
bw = W - 2*(skirt_t+skirt_gap);
bd = D - 2*(skirt_t+skirt_gap);
wall = 1.6; floor_t = 2;          // v0.6 減薄：下板牆 2.4 → 1.6、底板 3 → 2（腳柱和固定座不變）

// ---------- 荷重元（12/15 已量）----------
lc_L = 80; lc_W = 12.7; lc_H = 11;   // 12/16 使用者實量厚度 11 mm → 螺絲 25 − 11 = 14 mm 用來鎖塑膠
lc_hole_end = 5; lc_hole_pitch = 15;   // 實量（12/15）：80 mm 長，孔離端 5、孔距 15，與預設相同
d_fixed = 5.5;  head_fixed = 10.5;   // 固定端 M5（下方）
d_free  = 4.5;  head_free  = 9.0;    // 受力端 M4（上方）
screw_len = 25;
pad_len = 25;

// ---------- 下板腳柱 + X 型固定板 ----------
post_pos = [[65,42],[65,-42],[-65,42],[-65,-42]];
post_d = 16;
mid_t = 7;                     // X 臂厚
arm_w = 14;                    // X 臂寬
arm_rib_w = 4; arm_rib_h = 6;  // X 臂上方中央補強肋
hub = [-lc_L/2 - 5, -lc_L/2 + pad_len + 5, 16];   // 中心座 x 起、x 迄、半寬
z_mid = 9;
m3 = 3.4; m3_head = 6.5;
// v0.6.1：固定板用 4 支 M4×25 從下板底面往上鎖，孔裡印出螺紋（使用者 12/16 要求真的螺紋）
m4_clear = 4.5; m4_pilot = 3.4;
post_boss_d = 12; post_boss_top = 30;   // 固定板角落凸台：讓 M4×25 吃進螺紋約 20 mm
// 固定板↔腳柱：M4×25（手上的）從下板底面往上鎖，鎖進固定板「印出來的 M4 螺紋孔」
m4_head_d = 9; m4_head_h = 3.5;          // 底面沉頭孔（M4 丸頭 Ø8×3.1，腳墊蓋住）
post_thread_top = 29.5;                  // 固定板螺紋孔頂（盲孔，上面不穿）
// 印出來的螺紋：0.4 噴嘴可印的圓弧牙，留 0.4 mm 間隙
m4_thr = [4.4, 3.4, 0.7];                // [牙外徑, 牙內徑, 螺距]
m5_thr = [5.4, 4.3, 0.8];

// ---------- 上板 ----------
top_t = 3;                     // v0.6 減薄：上板 5 → 3（補強肋加深到 5 mm 維持剛性）
pad_free = 10;                 // 托架底部墊塊（壓在荷重元右端）；v0.6 加高讓 M4×25 螺柱藏進上板；v0.7 荷重元 11 mm、螺柱凸出 14 mm → 再加高 1.5 讓上板表面不穿孔
br_body = 6;                   // 托架本體厚
br_cb = 3.5;                   // 托架 M4 丸頭沉孔深
br_x = [8, 58]; br_hw = 25;    // 托架範圍（x 起迄、半寬）
pocket_d = 3;                  // 上板底面凹槽深（套住托架上半部）
fit = 0.3;                     // 凹槽間隙
// v0.6：托架併入上板成一體，上板表面無孔。
// M4×25 從荷重元「下方」往上鎖：頭頂在荷重元底面，螺紋穿出荷重元頂面約 12.3 mm 當定位螺柱，
// 上板底下的盲孔直接套在兩支螺柱上（重力壓住，可整片拿起來清洗）。
stud_hole_d = 4.8; stud_up = screw_len - lc_H;   // 螺柱突出荷重元頂面的長度
// v0.6.3：上板托架的 2 個孔改成 M4 螺紋孔，最後從下板底面的工具孔把 M4 往上鎖進上板 → 上板鎖緊
m4_lock_thr = [4.6, 3.6, 0.7];
key_d = 10; key_h = 3; key_fit = 0.3;   // 腳柱定位柱 Ø10×3、固定板凹槽多 0.3 mm（卡得住、手壓得進去）
m5_lock_thr = [5.6, 4.6, 0.8];   // 固定板鎖荷重元的 M5 螺紋孔   // 牙放寬一點，吸收荷重元金屬牙和塑膠牙的相位差
access_d = 10;                   // 下板底面工具孔（起子從這裡伸進去）
fast_preview = false;            // true：螺紋畫成圓孔，OpenSCAD 預覽不會卡
// 杜邦線卡槽（4 條）
wire_slot_w = 1.5; wire_pitch = 3.2; comb_h = 5; comb_len = 10;
comb_pos = [[-45,-35],[20,-35]];
rib_d = 5; rib_w = 2;
top_cb = 3;

// ---------- 電路板（放在下板，12/15 已量）----------
esp_L = 52.5; esp_W = 28.5; esp_ledge = 10;      // 實量（12/15）：DevKit V1 Type-C 約 52×28，下方排針約 8 mm
hx_L  = 34;   hx_W  = 21;   hx_ledge  = 4;         // 實量（12/15）：綠色 HX711 約 33×20
usb_w = 13; usb_h = 8;

// ---------- 接縫 ----------
seam_t = 5; m3_nut = 6.4; m3_nut_h = 2.8;
// v0.5.1：分件接縫改用 M5×25 自攻（不用螺帽）。左肋 13 mm 是穿孔、右肋 12 mm 是自攻孔
seam_tl = 13; seam_tr = 12; m5_clear = 5.5; m5_pilot = 4.3;
stop_gap = 1.5;                // 過載止擋：印死的柱子，頂端離上方零件 1.5 mm（不用螺絲；滿載下沉約 0.3 mm＋上板變形＋列印誤差）

// ---------- 衍生 ----------
pad_fixed = screw_len - mid_t - lc_H + 0.2;   // 固定端墊塊高：M5×25 尖端停在荷重元頂面下 0.2 mm
z_mid_top = z_mid + mid_t;
z_lc  = z_mid_top + pad_fixed;
z_lct = z_lc + lc_H;
z_br  = z_lct + pad_free;          // 托架本體底
z_top = z_br + br_body - pocket_d; // 上板底面
z_top_top = z_top + top_t;
wall_top  = z_top - 3;
skirt_low = z_top - 6;
inner_x = bw/2 - wall;
hub_c = [(hub[0]+hub[1])/2, 0];
fixed_holes = [-lc_L/2 + lc_hole_end, -lc_L/2 + lc_hole_end + lc_hole_pitch];
free_holes  = [ lc_L/2 - lc_hole_end,  lc_L/2 - lc_hole_end - lc_hole_pitch];
esp_pos = [inner_x - 2.5 - esp_L/2, 0];       // 右側兩臂之間，USB 朝右牆
hx_pos  = [-72, 0];                           // 左側兩臂之間，靠近荷重元出線端
// 過載止擋：在 X 臂上
function on_arm(p, t) = hub_c + t*(p - hub_c);
stop_pos = [on_arm(post_pos[0],0.62), on_arm(post_pos[1],0.62), on_arm(post_pos[2],0.7), on_arm(post_pos[3],0.7)];
// 右邊兩根在托架下方，左邊兩根在上板下方
function stop_top(p) = (p[0] > 0 ? z_br : z_top) - stop_gap;

module rrect(w, d, h, r) {
  r2 = min(r, w/2-eps, d/2-eps);
  translate([-w/2+r2, -d/2+r2, 0]) linear_extrude(h) offset(r=r2) square([w-2*r2, d-2*r2]);
}
module hexpocket(h) cylinder(d=m3_nut, h=h, $fn=6);
module seam_bolt(z, ys) for (y = ys) translate([0, y, z]) rotate([0,90,0]) {
  translate([0,0,-1]) thread_hole(m5_thr, seam_tr+0.5);           // 右：印出來的 M5 螺紋
  translate([0,0,-seam_tl-1]) cylinder(d=m5_clear, h=seam_tl+1+eps); // 左：穿孔
}
// 內螺紋（要減掉的形狀）：偏心圓扭轉 = 單線圓弧牙，0.4 噴嘴印得出來。入口加 0.5 mm 倒角方便起牙
module thread_hole(t, h) if (fast_preview) cylinder(d = t[1], h = h, $fn = 24); else {
  D = t[0]; d = t[1]; P = t[2]; r = (D + d) / 4; e = (D - d) / 4;
  linear_extrude(height = h, twist = -360 * h / P, slices = ceil(h / P * 24), convexity = 10)
    translate([e, 0]) circle(r = r, $fn = 32);
  translate([0,0,-eps]) cylinder(d1 = D + 1, d2 = d, h = 0.5 + eps, $fn = 32);
}
module half(side) intersection() { children(); translate([side<0 ? -500 : 0, -500, -100]) cube([500, 1000, 300]); }
// v0.7.1 電路板卡扣：板子從上面壓進去，扣勾卡住板子上緣（扳開扣勾就能拿出來）
clip_t = 1.4; clip_w = 6; clip_gap = 0.4; clip_hook = 0.9;
esp_top = floor_t + esp_ledge + 1.6; hx_top = floor_t + hx_ledge + 1.6;
clips = [
  [[esp_pos[0] - esp_L/2, esp_pos[1]],        0,   esp_top],   // ESP32 天線那端
  [[esp_pos[0] + esp_L/2, esp_pos[1] + 9.5],  180, esp_top],   // ESP32 USB 端（避開 Type-C）
  [[esp_pos[0] + esp_L/2, esp_pos[1] - 9.5],  180, esp_top],
  [[hx_pos[0] - hx_W/2,  hx_pos[1]],          0,   hx_top],    // HX711 長邊（排針在短邊）
  [[hx_pos[0] + hx_W/2,  hx_pos[1]],          180, hx_top],
];
module snap_clip(p, ang, zt) translate([p[0], p[1], 0]) rotate(ang) rotate([90,0,0])
  linear_extrude(clip_w, center=true) polygon([
    [-clip_gap-clip_t, 0], [-clip_gap, 0], [-clip_gap, zt + 0.15], [clip_hook, zt + 0.15],
    [-clip_gap, zt + 1.8], [-clip_gap-clip_t, zt + 1.8]]);
module corner_post(L, Wd, ledge) {
  g = 0.4; s = 6;
  for (sx=[-1,1], sy=[-1,1]) {
    cx = sx*(L/2 + g); cy = sy*(Wd/2 + g);
    difference() {
      translate([cx - s/2 + sx*1.5, cy - s/2 + sy*1.5, 0]) cube([s, s, ledge+3]);
      translate([cx - (sx>0? 20:0), cy - (sy>0? 20:0), ledge]) cube([20, 20, 10]);
    }
  }
}

// =============== 3. 下板 ===============
module bottom() {
  difference() {
    intersection() {
      rrect(bw, bd, wall_top, R-skirt_t-skirt_gap);
      union() {
        difference() {
          rrect(bw, bd, wall_top, R-skirt_t-skirt_gap);
          translate([0,0,floor_t]) rrect(bw-2*wall, bd-2*wall, wall_top, R-skirt_t-skirt_gap-wall);
        }
        for (p = post_pos) translate([p[0], p[1], 0]) {
          cylinder(d=post_d, h=z_mid);
          // v0.7.1 定位柱：固定板直接卡上去，螺絲只防往上掉
          translate([0,0,z_mid - eps]) { cylinder(d=key_d, h=key_h - 0.6 + eps); translate([0,0,key_h - 0.6]) cylinder(d1=key_d, d2=key_d - 1.2, h=0.6); }
          translate([p[0]>0 ? 0 : -40, -1.5, 0]) cube([40, 3, z_mid-2]);
          translate([-1.5, p[1]>0 ? 0 : -40, 0]) cube([3, 40, z_mid-2]);
        }
        for (y=[-1,1]) translate([-seam_tl, y>0? 40 : -66, 0]) cube([seam_tl+seam_tr, 26, 12]);
        translate([esp_pos[0], esp_pos[1], 0]) corner_post(esp_L, esp_W, floor_t + esp_ledge);
        translate([hx_pos[0],  hx_pos[1],  0]) corner_post(hx_W, hx_L, floor_t + hx_ledge);   // HX711 直放
        for (c = clips) snap_clip(c[0], c[1], c[2]);   // v0.7.1 卡扣：電路板壓下去會卡住
        // 杜邦線卡槽座
        for (c = comb_pos) translate([c[0] - comb_len/2, c[1] - (4*wire_pitch+3)/2, 0]) cube([comb_len, 4*wire_pitch + 3, floor_t + comb_h]);
      }
    }
    for (p = post_pos) translate([p[0], p[1], -eps]) { cylinder(d=m4_head_d, h=m4_head_h + eps); cylinder(d=m4_clear, h=z_mid + key_h + 1); }
    for (p = post_pos) translate([p[0], p[1], -eps]) cylinder(d=12.5, h=1);
    // 4 條杜邦線槽（線沿 X 方向壓進去）
    for (c = comb_pos, i = [0:3]) translate([c[0] - comb_len/2 - 1, c[1] - 1.5*wire_pitch + i*wire_pitch - wire_slot_w/2, floor_t + 1]) cube([comb_len + 2, wire_slot_w, comb_h]);
    // USB 開孔（右牆）
    translate([bw/2 - wall - 1, esp_pos[1] - usb_w/2, floor_t + esp_ledge + 1.6 + 1.6 - usb_h/2]) cube([wall+2, usb_w, usb_h]);
    seam_bolt(6.5, [47, 59, -47, -59]);
    // v0.6.2 減重：底板開六角孔（重量走腳柱→腳墊，底板只托電路板，不受力）
    floor_lightening();
    for (x = free_holes) translate([x, 0, -1]) cylinder(d=access_d, h=floor_t + 2);   // 工具孔
  }
}
hex_f = 16; hex_web = 3;          // 六角孔對邊寬、孔間肋寬
module floor_keep() {             // 不開孔的區域
  for (p = post_pos) translate(p) circle(r = post_d/2 + 6);
  for (p = post_pos) { translate([p[0]>0 ? p[0] : p[0]-40, p[1]-4]) square([40, 8]); translate([p[0]-4, p[1]>0 ? p[1] : p[1]-40]) square([8, 40]); }
  // 電路板底下也開孔，只留 4 個角座
  for (c = clips) translate(c[0]) rotate(c[1]) translate([-5, -6]) square([8, 12]);   // 卡扣底座
  for (sx=[-1,1], sy=[-1,1]) translate([esp_pos[0] + sx*(esp_L/2+1.9), esp_pos[1] + sy*(esp_W/2+1.9)]) square(14, center=true);
  for (sx=[-1,1], sy=[-1,1]) translate([hx_pos[0] + sx*(hx_W/2+1.9),  hx_pos[1] + sy*(hx_L/2+1.9)])  square(14, center=true);
  for (c = comb_pos) translate([c[0]-comb_len/2-5, c[1]-(4*wire_pitch+3)/2-5]) square([comb_len+10, 4*wire_pitch+13]);
  for (y = [-1,1]) translate([-seam_tl-4, y>0 ? 36 : -70]) square([seam_tl+seam_tr+8, 34]);
  difference() { square([bw+2, bd+2], center=true); offset(r=-(wall+4)) square([bw, bd], center=true); }
}
module floor_lightening() translate([0,0,-1]) linear_extrude(floor_t + 2) difference() {
  pitch = hex_f + hex_web;
  union() for (i = [-7:7], j = [-5:5]) translate([i*pitch*sqrt(3)/2, j*pitch + (i%2 ? pitch/2 : 0)]) circle(d = hex_f*2/sqrt(3), $fn=6);
  floor_keep();
}

// =============== 2. X 型固定板 ===============
module x_frame_2d() {
  for (p = post_pos) hull() { translate(hub_c) circle(d=arm_w); translate(p) circle(d=arm_w + 2); }
  translate([hub[0], -hub[2]]) square([hub[1]-hub[0], 2*hub[2]]);
  for (p = post_pos) translate(p) circle(d=post_d);
}
module mid() {
  difference() {
    union() {
      translate([0,0,z_mid]) linear_extrude(mid_t) x_frame_2d();
      // 臂上補強肋（避開中心座）
      difference() {
        for (p = post_pos) hull() {
          translate([hub_c[0], hub_c[1], z_mid_top - eps]) cylinder(d=arm_rib_w, h=arm_rib_h);
          translate([p[0] - sign(p[0])*10, p[1] - sign(p[1])*6, z_mid_top - eps]) cylinder(d=arm_rib_w, h=arm_rib_h);
        }
        translate([hub[0]-2, -hub[2]-2, 0]) cube([hub[1]-hub[0]+4, 2*hub[2]+4, 100]);
      }
      // 荷重元固定端墊塊
      translate([-lc_L/2 - 1, -(lc_W/2+1), z_mid_top - eps]) cube([pad_len + 1, lc_W + 2, pad_fixed + eps]);
      for (p = stop_pos) translate([p[0], p[1], z_mid_top - eps]) cylinder(d=9, h=stop_top(p) - z_mid_top + eps);
      for (p = post_pos) translate([p[0], p[1], z_mid_top - eps]) cylinder(d=post_boss_d, h=post_boss_top - z_mid_top + eps);
    }
    for (p = post_pos) translate([p[0], p[1], z_mid - 0.5]) thread_hole(m4_thr, post_thread_top - z_mid + 0.5);
    for (p = post_pos) translate([p[0], p[1], z_mid - eps]) cylinder(d=key_d + key_fit, h=key_h + 0.3);   // 定位凹槽
    // 固定端：M5×25 從下往上，先吃固定板＋墊塊的印出螺紋（約 14 mm），再鎖進荷重元
    for (x = fixed_holes) translate([x, 0, z_mid - eps]) thread_hole(m5_lock_thr, mid_t + pad_fixed + 2*eps);
  }
}

// =============== 1. 上板 ===============
module top() {
  difference() {
    union() {
      translate([0,0,z_top]) rrect(W, D, top_t, R);
      // 一體化托架（原紅色 bracket）＋墊塊
      translate([br_x[0], -br_hw, z_br]) cube([br_x[1]-br_x[0], 2*br_hw, z_top - z_br + eps]);
      translate([lc_L/2 - pad_len, -(lc_W/2+1), z_lct]) cube([pad_len + 1, lc_W + 2, pad_free + eps]);
      translate([0,0,skirt_low]) difference() {
        rrect(W, D, z_top - skirt_low + eps, R);
        translate([0,0,-1]) rrect(W-2*skirt_t, D-2*skirt_t, 100, R-skirt_t);
      }
      intersection() {
        translate([0,0,z_top - rib_d]) rrect(bw-2*wall-4, bd-2*wall-4, rib_d+eps, 6);
        difference() {
          union() {
            for (x=[-80,-40,0,40,80]) translate([x-rib_w/2, -D/2, z_top-rib_d]) cube([rib_w, D, rib_d+eps]);
            for (y=[-60,-20,20,60])   translate([-W/2, y-rib_w/2, z_top-rib_d]) cube([W, rib_w, rib_d+eps]);
          }
          translate([-lc_L/2-6, -lc_W/2-6, 0]) cube([lc_L+12, lc_W+12, 100]);
          translate([br_x[0]-3, -br_hw-3, 0]) cube([br_x[1]-br_x[0]+6, 2*br_hw+6, 100]);
        }
      }
      for (yr = [[27,37],[-37,-27],[44,62],[-62,-44]])
        translate([-seam_tl, yr[0], z_top - 12]) cube([seam_tl+seam_tr, yr[1]-yr[0], 12+eps]);
    }
    // M4 螺柱盲孔（不穿透表面）
    for (x = free_holes) translate([x, 0, z_lct - eps]) thread_hole(m4_lock_thr, stud_up + 0.8);
    seam_bolt(z_top - 6, [32, -32, 53, -53]);
  }
}

// =============== 托架 ===============
module bracket() {
  difference() {
    union() {
      translate([lc_L/2 - pad_len, -(lc_W/2+1), z_lct]) cube([pad_len + 1, lc_W + 2, pad_free + eps]);
      translate([br_x[0], -br_hw, z_br]) cube([br_x[1]-br_x[0], 2*br_hw, br_body]);
    }
    for (x = free_holes) translate([x, 0, 0]) {
      cylinder(d=d_free, h=100);
      translate([0,0,z_br + br_body - br_cb]) cylinder(d=head_free, h=10);
    }
  }
}

// =============== 參考件 ===============
module load_cell() color("silver") difference() {
  translate([-lc_L/2, -lc_W/2, z_lc]) cube([lc_L, lc_W, lc_H]);
  translate([0,0,z_lc+lc_H/2]) rotate([90,0,0]) hull() for (x=[-8,8]) translate([x,0,-10]) cylinder(d=9, h=20);
}
module pcbs() {
  color("royalblue") translate([esp_pos[0]-esp_L/2, esp_pos[1]-esp_W/2, floor_t + esp_ledge]) cube([esp_L, esp_W, 1.6]);
  color("green")     translate([hx_pos[0]-hx_W/2,  hx_pos[1]-hx_L/2,  floor_t + hx_ledge]) cube([hx_W, hx_L, 1.6]);
}

if (part == "assembly") {
  color("dimgray") bottom();
  color("orange") mid();
  load_cell();
  color("whitesmoke", 0.6) top();
}
if (part == "exploded") {
  color("dimgray") bottom();
  color("orange") translate([0,0,30]) mid();
  translate([0,0,30]) load_cell();
  translate([0,0,80]) color("whitesmoke") top();
}
if (part == "bottom")       bottom();
if (part == "bottom_left")  half(-1) bottom();
if (part == "bottom_right") half( 1) bottom();
if (part == "mid")          translate([0,0,-z_mid]) mid();

if (part == "top")          translate([0,0,z_top_top]) rotate([180,0,0]) top();
if (part == "top_left")     translate([0,0,z_top_top]) rotate([180,0,0]) half(-1) top();
if (part == "top_right")    translate([0,0,z_top_top]) rotate([180,0,0]) half( 1) top();

// 螺紋試印片（約 15 分鐘）：先印這個確認 M4/M5 鎖得進去，再印固定板
if (part == "thread_test") difference() {
  hull() for (x = [0, 18]) translate([x,0,0]) cylinder(d=12, h=12);
  translate([0,0,0])  thread_hole(m4_thr, 12 + eps);
  translate([18,0,0]) thread_hole(m5_thr, 12 + eps);
}
