# VideoDL

**公开解析，媒体不经服务器。** VideoDL 把国内外主流分享链接分别标为官方嵌播、原站打开或源站直链。源站授权、地区和登录限制保持不变。第一版不接第三方解析服务，不上传或保存 Cookie，不抓视频文件，不在服务器合并音视频。

- 官方播放器：B 站长链、YouTube、TikTok 长链、Vimeo 公开链接、Dailymotion。播放器由用户点击才加载。不允许嵌播的视频回原站；浏览器没有直接链接时不要显示下载成功。
- 链接识别和原站入口：抖音、快手、小红书、微博、腾讯视频、爱奇艺、优酷、芒果 TV、Netflix 等。平台短链目前在原站打开，不进行无边界的后端跳转。
- 开放直链：Wikimedia Commons 上已给定的媒体文件 URL；Internet Archive 明确标注开放授权且允许访问的条目的完整 MP4 / WebM / OGV。直接打开源站链接，浏览器按源站响应决定播放或下载。
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) 运行于独立的只出站解析代理。适配 B 站、YouTube、TikTok、抖音、Vimeo、Dailymotion 的部分公开页面，仅解析元数据。Cloudflare 另从不同出口用 HEAD 验证允许的源站域名与视频类型；无法独立访问就回原站，不做 Cookie 注入、视频中转或合并。

独立 Cloudflare Worker yukino-videodl，读取固定的 archive.org/metadata/、管理短期解析队列及探测白名单 CDN；不具备代理接口。运行 node --test videodl/test/*.test.mjs 与 node videodl/build.mjs 后再发布。
