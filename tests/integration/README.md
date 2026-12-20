# Sidebar+ Dev 隔离回归

这些脚本只操作新建的一次性 A、B 测试主机。不要把真实配置、用户目录或现有浏览器资料拷入夹具。测试会归档合成工作区、停止测试后台、暂停测试插件进程并替换临时插件代码。不要跳过隔离入口直接运行内部脚本。

## Web 和升级

在独立工作树的根目录执行。需要 Linux x86-64、允许无特权用户命名空间的 bubblewrap、iproute2、Bash、Git、curl、tar、Node 24.18 或相近的 24+ 版本、npm 和 Playwright Firefox 所需系统库。预留约 6 GB 临时空间。新版后台自动图标缓存为 5 分钟，图标替换和复原两轮都要等公开接口返回新版本，最长会额外等待约 12 分钟。使用本分支的基线提交 `2bf0ba4a31e29f2e6ed163685e5c6a3e3c4a4daf` 还原含 #39 的原 Dev。若提交不可用，先恢复本分支的完整提交历史，不要以正式版或当前产品代码代替。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
node --test tests/host-channel.test.mjs
git diff --check 2bf0ba4a31e29f2e6ed163685e5c6a3e3c4a4daf
./tests/integration/run.sh 0.22.1
```

未来升级前可把最后一条换成 `./tests/integration/run.sh latest`。它读取 npm 正式标签，打印解析到的精确运行版本。测试通过只对当次版本有效。若新版本不再包含内置 Web、SDK 约定变化或完整场景未跑完，应记录为待重新验证。

- 下载阶段只准备临时依赖和独立 Firefox，固定 Playwright 1.66.1。基线按原锁文件使用 SDK 0.21.1，目标版本在临时目录使用同版本 SDK 和它声明的 Zod peer。原项目依赖保持不变。
- 运行阶段使用独立网络、进程、挂载、IPC 和主机名空间。仅有回环、无外部路由、无日用 HOME、无日用图形会话。命名空间内的 A、B 分别位于 `/lab/home-A` 和 `/lab/home-B`，Paseo 数据位于各自 `paseo` 子目录。仅监听 `127.0.0.1:44173` 与 `127.0.0.1:44174`，中继、语音均关闭。夹具不配置真实账号或模型。
- Web 初始配对目录和侧栏键由测试写入全新的浏览器资料，许可逐个通过真实界面选择。每轮只有一个客户端连接两个后台。先跑 0.21.3 P0，再换回产品代码。每个主测试都用独立资料，重开和升级场景明确复用自己的资料。
- 第一行 `Review directory` 后为本轮临时目录。结果在 `results/baseline` 和 `results/latest`，包括 JSON 及截图。每轮重新创建目录，不在失败目录中重复播种。出现失败先检查日志、截图及退出码。不要把原始临时目录当交付包，它含临时身份和设备资料。

| 文件 | 核对内容 |
| --- | --- |
| `probe.tsx.in`、`p0.mjs` | 两个真实 Allow，正反顺序，同一固定视图交接，读回 revision，只改 B 组色 |
| `browse.mjs`、`mobile.mjs` | 往返、全部、图标、跳转、快速连点、记忆、中文浅深色和窄屏触控 |
| `edits.mjs`、`guard.mjs` | 子组、归属、配色、拖拽、冲突、保存锁和迟到响应。暂停的进程必须是命名空间内 B 后台唯一匹配的测试插件子进程 |
| `faults.mjs`、`device.mjs` | 拒绝执行、缺失和损坏、下线重连、重载、移除、设备选择损坏和版本冲突 |
| `variants.mjs`、`preferences.mjs`、`empty.mjs` | 同 ID、同远端、置顶、隐藏顺序、状态、标签、分页、#39、批量归档、空组和后台工作区 |
| `icons.mjs` | 运行中替换和还原 B 的项目图标。待后台公布新 revision，再核对手动刷新、单机和前台返回，A 的图标保持不变 |
| `foreground.mjs` | 无头 Firefox 模拟可见性事件，验证设置重读、分区颜色和单区重试 |
| `rollback.mjs`、`upgrade.mjs` | 在原安装键下换回原 Dev，检查混装。保持主机身份、HOME、客户端资料，先升级 B 再升级 A |
| `projectless.mjs` | 新版受管的无项目工作区、筛选、置顶和路由 |

## Linux Electron

使用从发行包解出的 **Paseo 软件副本**。不启动日用客户端。需要 `xdotool`、`xdpyinfo`、`xmessage` 和 Xvfb。若未系统安装 Xvfb，可把解压包根目录作为第四参数。脚本先比对 Web 轮次的产品文件和当前工作树，再在一次性命名空间中只读挂载应用、开启独立 Xvfb、关闭自动更新与内置后台，使用全新资料。

```sh
# LAB 为上一步的 Review directory。APP_0213、APP_0221 分别指向含 Paseo.bin 的已校验副本。
for suite in baseline latest; do
  ./tests/integration/desktop.sh "$LAB/$suite" "$APP_0213" 0.21.3 "$XVFB_ROOT"
  ./tests/integration/desktop.sh "$LAB/$suite" "$APP_0221" 0.22.1 "$XVFB_ROOT"
done
```

`Desktop review directory` 下的 `evidence` 含两种加载顺序和两个保留资料的冷启动结果。Playwright 只连接这个隔离 Electron。实测版本会模拟页面焦点，测试在 X11 切换焦点期间断开工具，检查可信 blur、focus 和此前列表被刷新。冷启动使用相同资料，不能再次注入配对或权限。

## 证据与清理

文件比较以各主机五个 Dev 设置文档的 SHA-256、修改时间和目录写事件为准。夹具初始化和主动注入的冲突不计入浏览窗口。测试在私有命名空间内停止后台，退出后该进程空间全部释放。复核并保留脱敏证据后，只删除本轮明确记录的一次性目录。不要执行全局进程清理或按模糊路径批量删除。

Android 使用单独的[原生模拟器流程](android/README.md)。模拟器结果只适用于该环境，真实手机仍需单独验证。
