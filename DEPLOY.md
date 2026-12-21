# 公网部署

项目已包含 Render Blueprint 配置和 Dockerfile。Render 部署完成后会提供 HTTPS 公网网址，浏览器客户端会自动使用安全 WebSocket 连接。

## 使用 Render 部署

1. 将本目录推送到 GitHub 仓库。
2. 登录 Render，选择 **New → Blueprint** 并连接该仓库。
3. Render 读取 `render.yaml` 后创建 `dead-last-game` 服务，点击确认部署。
4. 等待部署状态变为 Live，打开 Render 提供的 `https://...onrender.com` 地址。
5. 把这个网址发给其他玩家。所有玩家输入相同房间号即可联机。

免费实例在一段时间没有访问后会休眠，下一位玩家打开时需要等待服务唤醒。房间和对局状态保存在服务内存中，服务重启后房间会清空。

## Docker 部署

在本目录执行 `docker build -t dead-last-game .`，再执行 `docker run -p 3000:3000 dead-last-game`。公网主机需要将 HTTPS 反向代理到容器，并允许 WebSocket Upgrade 请求。
