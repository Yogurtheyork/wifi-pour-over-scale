// 輕量預覽：螺紋畫成圓孔、圓比較粗，OpenSCAD 不會卡。要輸出 STL 請用 scale_enclosure.scad 或 stl/ 資料夾
// 開好後按 F6 算一次，之後旋轉就很順
include <scale_enclosure.scad>
fast_preview = true;
$fn = 20;
part = "exploded";   // 改成 "assembly" 看組好的樣子
