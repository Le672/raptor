# 全国铁路运行图：速度上色

线路使用整个运营线路的最高已核实运营限速（km/h）上色，各区段限速并不相同。不能用车辆最高速度、设计速度、试验速度，亦不从 OpenStreetMap 的轨段 maxspeed 估算。后者仍是独立路由数据。

- src/data/rail-line-operating-speeds.json 是人工核验表：id、name、maxOperatingSpeedKmh 和原始出处 sourceUrl；可附 asOf、effectiveDate、sectionNote、evidence。
- aliases 和 refs 仅写真实线路的明确同义名称或完整线路编号，禁止区段、站名、项目名或共享编号。关系 ID 仅指明确的基础设施 route=railway；不可用旅客列车 route=train 代替。
- 新 OSM PBF 快照保留线路成员及原始名称、编号。既有快照仅能按显式 wayIds（应保留身份来源的证据）上色，不从几何、距离或线路速度反推。匹配冲突、证据不足或未生效的限速都按待核实处理。专用线不继承干线颜色。
- CI 使用同一分类结果生成远景栅格和近景轨道样式，静态资源从本站加载。生成的 line-speed-audit.json 记录来源、匹配方式、已覆盖轨段和待核实范围。工作区的生成瓦片不应提交；更新证据不会改写旧 CDN 资源。
