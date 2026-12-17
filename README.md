# City Drone（名古屋）

名古屋市全域（16区・1,341区画）を、PLATEAU 3D都市モデルの写真付き建物と国土地理院の航空写真・標高の中で、仮想ドローンで飛び回るブラウザアプリです。iPhoneでも動くよう、データを事前に軽量化して自前で配信しています。

## しくみ
- 描画: three.js r187（WebGL）。建物は区画ごとに、近く=高精細（写真1024px）、遠く=簡略形状（写真256px）を読み分け、離れたら破棄します。
- 建物データ: PLATEAU の 3D Tiles（b3dm, Draco）を `tools/` のスクリプトで変換。
  - テクスチャ: 元の最大8192pxのWebPを縮小し、KTX2（Basis Universal ETC1S）に圧縮。GPU上でも圧縮されたままなのでiPhoneのメモリを大きく節約。
  - 形状: Meshopt圧縮＋量子化（EXT_meshopt_compression / KHR_mesh_quantization）、遠景用はMeshoptで簡略化。
  - 3.9GB → 98MB。
- 当たり判定: three-mesh-bvh（BVHでレイキャスト）。
- 地面: 地理院タイル（シームレス空中写真）＋標高タイル（dem_png）で起伏を再現。

## 操縦
- スマホ: 左スティック = 上昇・下降／旋回、右スティック = 前後／左右
- PC: W/S 前後、A/D 左右、←/→ 旋回、↑/↓ または Space/Shift 上昇・下降、C 視点、B 高速

## データの出典
- 建物: [3D都市モデル（Project PLATEAU）名古屋市](https://www.mlit.go.jp/plateau/)（国土交通省）を加工
- 地面: [地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)（シームレス空中写真・標高タイル）

`cesium.html` は以前のCesiumJS版（参考用）です。
