# City Drone（名古屋ドローンフライト）

名古屋市全域を、PLATEAU 3D都市モデル（建築物・LOD2/テクスチャ優先）と国土地理院の航空写真の中で、仮想ドローンで飛び回るブラウザアプリです。APIキー不要。

- 操縦（スマホ）: 左スティック = 上昇・下降／旋回、右スティック = 前後／左右
- 操縦（PC）: W/S 前後、A/D 左右、←/→ 旋回、↑/↓ または Space/Shift 上昇・下降、C 視点、B 高速
- 名所へワープ: 名古屋駅・名古屋城・栄・大須・熱田神宮・名古屋港・東山スカイタワー・金山

## データ
- 建物: [3D都市モデル（Project PLATEAU）](https://www.mlit.go.jp/plateau/) 国土交通省（PLATEAU 配信サービスの複合 tileset `23-bldg-maxlod2-latest`）
- 地面: [地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)（シームレス空中写真・標準地図）
- 描画: [CesiumJS](https://cesium.com/platform/cesiumjs/) 1.148

`index.html` 1枚で動きます。GitHub Pages などの静的ホスティングに置いて開いてください。
