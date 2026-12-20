# Android 原生隔离验证

## 可复现环境

测试采用社区发行的 Bliss OS 16.9.7 Generic FOSS，API 33，x86-64。使用 QEMU 8.2.2、KVM、2 个虚拟 CPU、3 GiB 内存、无头软件渲染、412 × 915 逻辑屏幕和新建的 6 GiB 稀疏 ext4 数据盘。使用 adb 34.0.4 在模拟器内操作正常界面。没有连接 USB、日用图形会话、GPU、真实账号或模型。设备上的输入来自 Android input，不能代替真实手机手势验收。

| 已核对输入 | SHA-256 |
| --- | --- |
| [Bliss OS 官方 FOSS 镜像目录](https://sourceforge.net/projects/blissos-x86/files/Official/BlissOS16/FOSS/Generic/) 中的 `Bliss-v16.9.7-x86_64-OFFICIAL-foss-20241011.iso` | `735cb962ec6bd92b62eb82a812831a38d79a0dfdf12b7973d2d0f7ab001ba68e` |
| [官方 0.21.3 APK](https://github.com/getpaseo/paseo/releases/download/v0.21.3/paseo-v0.21.3-android.apk) | `e437e9ffdb4129fe58e8cc70d54b0814feef01ce3cf9242d8959066210e27643` |
| [官方 0.22.1 APK](https://github.com/getpaseo/paseo/releases/download/v0.22.1/paseo-v0.22.1-android.apk) | `78a4f790d40911c5ffe52d85721eef3170baa6f4ccacc3dc49ae79d02fd03b83` |

## 复验步骤

1. 先按 [Web 复验说明](../README.md) 准备两个版本已核对的依赖。将脚本复制到全新的临时目录，来源为 [Android 辅助脚本](./)，另建空的 `integration/`、`home/`、`runtime/`。只复制 Web 测试目录中 `baseline/bin`、`baseline/node_modules`、`baseline/current` 到 `integration/`，再复制仓库的 `tests/integration/cmd` 和 `seed.mjs` 到同一目录。把新版的 `latest/node_modules` 放入 `integration/next/`。不复制任何既有 HOME、身份、浏览器资料或设备数据。
2. 将软件源中的 QEMU、SeaBIOS、adb 及依赖仅解压至 `qemu-root/`，保留包内的 `usr/` 结构。准备 `isoinfo`。核对上表哈希，把 ISO 副本命名为 `Bliss-v16.9.7-x86_64-OFFICIAL-foss-20241011.complete.iso`。在 `runtime/data.ext4` 新建普通文件格式的虚拟盘，只在该新文件上创建 ext4，不使用物理磁盘。
3. 在临时目录用 `./isolate-android.sh /bin/bash` 开启独立环境。以后的命令全部在**该隔离 shell** 中运行。核对主机名为 `sidebar-native-lab`、仅有已启用的回环接口、路由表为空、日用 HOME 和 USB 不可见。在同一 shell 后台分别运行 `./start-hosts.sh` 和 `./run-bliss.sh`。前者只在新命名空间的回环地址启动 A、B，首次播种并核对两份 Dev 均 running。后者每次校验镜像并只读挂载它。
4. 用虚拟机自身的调试控制台启用本机 adb 服务，使用隔离回环映射 `127.0.0.1:45555` 连接此虚拟机。禁止更改认证策略或接入其他设备。`native-commands.sh` 固定指向这个序列号。安装已校验的 0.21.3 APK，启动 `sh.paseo/.MainActivity`，设置宽高 412×915 和密度 160。
5. 通过 Direct connection 依次输入访客机的虚拟网关 `10.0.2.2` 和端口 44173、44174。按各自临时主机身份与安装键核对提示，逐一点击 Allow。在设备 Hosts 中命名为 Lab A 和 Lab B。在 Settings → Sidebar → View 中选择 Sidebar+ (Dev)。不写入或伪造设备的信任记录。
6. 从已完成配对的应用主界面运行 `./native-smoke.sh`。它只用真实界面层级、点击及截图检查切换和只读分区。可以用 `./native-snapshot.sh 名称` 保存任意阶段的层级和截图，名称只用 ASCII 字母、数字、下划线及短横线。首次浏览、编辑前后、返回前台及升级后分别比对两台后台各五份文档的哈希和修改时间。
7. 经组菜单修改临时 B 组色，核对只出现预期差异。在同一数据盘用 `./native-commands.sh install -r <新版APK文件>` 原地升级。保持设备资料，用相同的临时主机 HOME 先停原后台并等启动脚本退出，再为两端的测试 HOME 创建 `use-upgrade` 标志，重新运行 `./start-hosts.sh`。核对身份、选择和折叠。换图测试仅对临时项目内的图标文件操作，先等公开的 `projects.list()` 返回新 revision，再回到应用核对。
8. 退出时仅关闭本次虚拟机、隔离 adb 和两个临时后台，随后退出命名空间。保留脱敏记录，不提交镜像、原始资料盘、临时密钥或软件包。
