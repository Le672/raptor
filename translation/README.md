# 中英日页面翻译

页头语言菜单包含原文、中文、English 和日本語。中文是界面的源语言，英文和日文界面优先使用 shared/i18n/labels.mjs 内的固定译文。其他页面文字及新增新闻标题通过本站自托管模型翻译。用户输入框的值、编辑内容和代码块不进入翻译队列。

模型译文可能存在用词错误，菜单可随时恢复最新原文。动态内容更新后会重新翻译。跨子站的语言选择通过本站域 Cookie 保存，译文缓存保存在当前标签页会话中。

## 服务

正式入口为 https://tools.yukino.bond/lab/api/translate ，站内备用入口为 https://www.yukino.bond/api/page-translation 。浏览器直连失败时使用备用入口，两条线路共用同一自托管模型和总超时预算。备用入口只转发翻译正文，不转发账号 Cookie 或认证头。仅接受中文、英文、日文三个语言代码。非英语方向使用英语作为中间语言。运行期间无需调用第三方翻译接口。

运行库固定在 requirements.txt，模型来自 Argos 官方包目录 https://github.com/argosopentech/argospm-index 。模型不随 Git 仓库发布。安装的模型为 zh_en 1.9、en_zh 1.9、en_ja 1.1、ja_en 1.1。模型本身的作者及授权信息请参阅其包内文件和官方目录。

独立服务使用 systemd 动态用户，CPU 上限为单核的 60%，内存上限 1536 MiB。最多同时加载两个模型，并发等待最多四个请求。翻译结果以内容哈希和语言对为键缓存到 SQLite，最多保留五万条记录，六十天未使用的结果被清理。请求文本、账号及认证信息不会写入运行日志。

Nginx 只将固定路径转发到本地 Unix 套接字。跨域响应限本站域名，按传入的访客地址限流。单次请求最多十六条文本和三千六百个字符。服务繁忙或超时时，前端保留原文并显示重试按钮。

## 部署与回滚

先安装 requirements.txt 和上述四个官方模型，目录为 /opt/yukino-translate/models/<语言对>/<包名> 。每个包包含 metadata.json、sentencepiece.model 和 model 目录。

install_remote.py 在现有实验室 VPS 上执行，调用方通过 SOURCE_B64 提供 service.py 内容。安装前备份服务代码、systemd 单元、Nginx 和 Compose 配置。安装会先检查真实健康响应与 Nginx 配置，再重建现有 edge 容器加载只读套接字挂载。失败会恢复原配置。

前端集成由主站入口及 prepare-site-shell.mjs 统一打包。修改 shared/i18n 会触发各自已有的部署工作流。

## 验证

运行 python -m unittest discover -s translation，以及 npx vitest run src/test/page-translation.test.ts。验证范围包括批量限制、语言对缓存隔离、动态新闻、恢复原文、过期请求结果和输入内容隔离。真实模型及跨域接口另需在部署环境以公开示例句验收。
