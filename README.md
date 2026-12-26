# Planbook
大家保险计划书系统

公开源码基线为 V3.6。main 保存主线，staging 用于审核后的测试版本。正式发布仍由人工控制。不要运行旧 upgrade.sh 来初始化测试站。请勿提交真实客户信息、演算表、密码或数据库，公开仓库的工单和日志也应脱敏。

## 本地检查
安装 Python 3.12 和 Node.js 22，在独立虚拟环境中运行 python -m pip install -r requirements.txt 和 python check.py。

## Ubuntu 测试站
确认 18096 空闲、服务器可以访问 GitHub，已安装 Git、curl、Node 22、python3-venv。以下按全新专用账户编写。先确认正式数据和密钥对该账户不可读。公开仓库只读拉取无需部署密钥。

    sudo useradd -m -d /srv/pbstage -s /bin/bash pbstage
    sudo -iu pbstage
    git clone -b main https://github.com/ryan1630/Planbook.git repo
    python3 -m venv env
    env/bin/python -m pip install -r repo/requirements.txt
    env/bin/python repo/check.py
    exit

回到 ubuntu 账户，检查服务文件后安装。

    sudo install -m 644 /srv/pbstage/repo/preview.service /etc/systemd/system/pb-preview.service
    sudo systemctl daemon-reload
    sudo systemctl enable --now pb-preview
    sudo journalctl -u pb-preview -n 30

Windows 执行 ssh -N -L 18096:127.0.0.1:18096 ubuntu@服务器地址，保持窗口开启。访问 http://127.0.0.1:18096/planbook/ 。首次后台密码在服务器 /srv/pbstage/repo/.stage/data/password，仅本机查看。只使用虚构测试数据。

## 日常流程
按需求号建分支，例如 PB-D-001。提交后查看 Actions，人工审查代码并确认通过后合并到 staging。服务器每两分钟检查分支，独立执行 check.py，不读取 Actions 状态。只允许可信人员更新 staging，代码拥有测试账户权限。测试站仍和正式站共用主机资源。依赖或部署工具变更需单独更新虚拟环境或管理脚本。

验收记录写在合并请求中，注明需求号、提交号、预期、实测、截图及结论。检查手机导出、负值留空、四项指标及历史产品。自动测试只覆盖语法、页面和基础接口权限。验收后合并 main 不会更新正式站。

检查失败保留运行版本。启动失败会尝试重启上一版，数据库不会回滚。用 git revert 撤销问题提交后再合并到 staging。历史目录保留在 .stage，定期检查容量。停用测试站用 sudo systemctl disable --now pb-preview。
