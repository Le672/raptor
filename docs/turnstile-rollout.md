# Yukino 免费人机验证

仅用 Cloudflare Turnstile **Free / Global / Managed**，预清除关闭。为 `yukino.bond` 注册主机名；服务端另核对每个动作允许的主机及动作名称。不要启用整区 Challenge／Under Attack，也不要把生产密钥写入仓库、客户端配置、构建日志或聊天。中国大陆专用 Turnstile 属于 Enterprise；本项目不启用收费产品。免费 Global 上线前应从中国大陆网络和移动设备实测。

## 发布顺序

1. 发布支持组件的新客户端和服务端，保持未配置（不增加验证、不改变旧客户端）。
2. 在 Pages 主项目和 VideoDL Worker 的运行环境中，各写入对应 widget 的 `TURNSTILE_SITE_KEY`（公开变量）和 `TURNSTILE_SECRET_KEY`（秘密）。先设 `TURNSTILE_MODE=staged`。如采用不同 widget，应分别设置对应密钥。以加密秘密存储留存服务端密钥。
3. 对 Pages 的新 F1 转写单独设置 `F1_TURNSTILE_MODE=staged`（与登录共用密钥）；已有或进行中的结果不触发挑战。
4. 在正式域名逐项检查免登录浏览、普通登录、PWA 内登录、四个内容站、VideoDL 的预览及有直链资格的合法样本；使用无效凭据也能确认请求进入现有登录校验，无需暴露用户密码。确认机器调用未变化。
5. 只有通过上述检查后才切 `TURNSTILE_MODE=required`。每个部署可以独立回退到 staged 或删除 mode。若密钥不全、Cloudflare 服务不可连接或 token 失效，强制模式不放行并提示重试。staged 模式用于确认覆盖，**不是强制防护**。

## 范围

- 主站、个人中心与共用账户入口：提交登录时验证。小说、轻小说、漫画、影视通过各自已有的登录接口将同一个用途的 token 转交中心认证；只验证一次。
- VideoDL：仅对使用服务器队列的「查找视频直链」提交验证。原站直链、官方预览、队列状态查询、心跳、工作器和公开健康检查不验证。
- 邮箱注册沿用已上线的独立 Turnstile，不再叠加。主站注册本来就交由邮箱完成。公开浏览、状态节点、定时更新、Webhook、现有已认证会话与只读接口不阻断。
- Cloudflare 免费测试密钥只允许进入测试环境。刷新、重试或新提交都获取新 token；不将 token 写入日志、缓存、队列或存储。
