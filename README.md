# Epoch City (Prototype A)

模块化 3D 昼夜切换城市战术、骰子拼点与卡牌指挥多人联机游戏。

## 快速启动

```bash
npm install
npm start
```

默认监听 `http://0.0.0.0:3080`，本地浏览器打开 `http://localhost:3080` 即可进入。

## 环境变量与公网 / 云服部署

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | 监听网卡地址（`0.0.0.0` 允许局域网与公网访问） |
| `PORT` | `3080` | HTTP 与 WebSocket 共用端口 |

示例（Linux / macOS / Windows PowerShell）：

```bash
HOST=0.0.0.0 PORT=8080 node server/index.js
```

```powershell
$env:HOST="0.0.0.0"; $env:PORT="8080"; node server/index.js
```

## 多人联机与房间链接

- 默认房间：`ws://<你的服务器IP或域名>:<PORT>/ws?room=main`
- 自定义独立房间：在 URL 后附加 `?room=<房间名>`（仅限字母、数字、`-`、`_`，例如 `?room=squad01`），相同房间名的玩家会进入同一座 3D 城市并实时同步：
  - 第 1 位连入自动控制 **苍蓝同盟 (`f1`)**
  - 第 2 位连入自动接管 **绯红议会 (`f2`)**
  - 第 3 / 第 4 位连入自动认领 **琥珀财团 (`f3`)** / **翠影结社 (`f4`)**，并立即在城内对应据点增援部署 5 名干员加入多方混战
  - 玩家断开连接后，已部署的空位阵营会自动交由 AI 托管

## 自动化测试

```bash
node --test server/combat/combat.test.cjs
node --test tests/proto_a_server_test.mjs
```
