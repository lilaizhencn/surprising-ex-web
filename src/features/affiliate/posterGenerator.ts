import QRCode from "qrcode"
import { registrationInviteLink } from "./invitation"

export interface PosterOptions {
  readonly inviteCode: string
  readonly rebateRatePercent: number
  readonly userId: string
}

async function createQrCanvas(url: string, size: number): Promise<HTMLCanvasElement> {
  const qrCanvas = document.createElement("canvas")
  await QRCode.toCanvas(qrCanvas, url, {
    width: size,
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#0a0d1a", light: "#ffffff" },
  })
  return qrCanvas
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

export async function renderInvitationPoster(options: PosterOptions): Promise<string> {
  const width = 900
  const height = 1360
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas 2D context unavailable")

  const link = registrationInviteLink(options.inviteCode)

  // Deep obsidian institutional background
  const bg = ctx.createLinearGradient(0, 0, width, height)
  bg.addColorStop(0, "#070912")
  bg.addColorStop(0.5, "#0d1324")
  bg.addColorStop(1, "#070910")
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, width, height)

  // Subtle ambient radial glows (gold + cyan)
  const goldGlow = ctx.createRadialGradient(width * 0.8, 180, 20, width * 0.8, 180, 440)
  goldGlow.addColorStop(0, "rgba(245, 196, 81, 0.22)")
  goldGlow.addColorStop(1, "rgba(245, 196, 81, 0)")
  ctx.fillStyle = goldGlow
  ctx.fillRect(0, 0, width, height)

  const cyanGlow = ctx.createRadialGradient(140, height * 0.65, 20, 140, height * 0.65, 420)
  cyanGlow.addColorStop(0, "rgba(45, 212, 191, 0.14)")
  cyanGlow.addColorStop(1, "rgba(45, 212, 191, 0)")
  ctx.fillStyle = cyanGlow
  ctx.fillRect(0, 0, width, height)

  // Subtle architectural grid
  ctx.strokeStyle = "rgba(255, 255, 255, 0.035)"
  ctx.lineWidth = 1
  for (let x = 60; x < width; x += 60) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
  }
  for (let y = 60; y < height; y += 60) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(width, y)
    ctx.stroke()
  }

  // Outer champagne-gold hairline frame
  drawRoundedRect(ctx, 32, 32, width - 64, height - 64, 28)
  ctx.strokeStyle = "rgba(245, 196, 81, 0.35)"
  ctx.lineWidth = 1.5
  ctx.stroke()

  // Brand header
  ctx.fillStyle = "#f5c451"
  ctx.font = "700 28px 'Inter', 'SF Pro Display', system-ui, sans-serif"
  ctx.fillText("AETERN", 76, 108)

  ctx.fillStyle = "rgba(245, 196, 81, 0.14)"
  drawRoundedRect(ctx, width - 296, 76, 220, 42, 21)
  ctx.fill()
  ctx.strokeStyle = "rgba(245, 196, 81, 0.45)"
  ctx.stroke()
  ctx.fillStyle = "#f9dfa0"
  ctx.font = "600 15px 'Inter', system-ui, sans-serif"
  ctx.textAlign = "center"
  ctx.fillText("EXCLUSIVE INVITATION", width - 186, 102)
  ctx.textAlign = "left"

  // Main headline
  ctx.fillStyle = "#f8fafc"
  ctx.font = "700 54px 'PingFang SC', 'Inter', system-ui, sans-serif"
  ctx.fillText("受邀开启机构级", 76, 220)
  ctx.fillStyle = "#f5c451"
  ctx.fillText("数字资产交易体验", 76, 290)

  ctx.fillStyle = "#94a3b8"
  ctx.font = "400 22px 'PingFang SC', 'Inter', system-ui, sans-serif"
  ctx.fillText("低延迟撮合 · 全产品线覆盖 · 透明资产托管", 76, 344)

  // Three feature pillars
  const pillars = [
    { title: "微秒级撮合", desc: "Aeron 确定性核心引擎" },
    { title: "全产品矩阵", desc: "现货 / 永续 / 交割 / 期权" },
    { title: "专属返佣", desc: `最高 ${options.rebateRatePercent}% 手续费回馈` },
  ]
  pillars.forEach((item, index) => {
    const x = 76 + index * 254
    const y = 398
    drawRoundedRect(ctx, x, y, 236, 134, 16)
    ctx.fillStyle = "rgba(255, 255, 255, 0.04)"
    ctx.fill()
    ctx.strokeStyle = "rgba(255, 255, 255, 0.1)"
    ctx.lineWidth = 1
    ctx.stroke()

    ctx.fillStyle = "#f5c451"
    ctx.font = "600 20px 'PingFang SC', 'Inter', system-ui, sans-serif"
    ctx.fillText(item.title, x + 22, y + 52)
    ctx.fillStyle = "#cbd5e1"
    ctx.font = "400 16px 'PingFang SC', 'Inter', system-ui, sans-serif"
    ctx.fillText(item.desc, x + 22, y + 92)
  })

  // Centerpiece Invite Code Card
  drawRoundedRect(ctx, 76, 584, width - 152, 236, 22)
  const codeCardGrad = ctx.createLinearGradient(76, 584, width - 76, 820)
  codeCardGrad.addColorStop(0, "rgba(245, 196, 81, 0.14)")
  codeCardGrad.addColorStop(1, "rgba(45, 212, 191, 0.08)")
  ctx.fillStyle = codeCardGrad
  ctx.fill()
  ctx.strokeStyle = "rgba(245, 196, 81, 0.45)"
  ctx.lineWidth = 1.5
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.fillStyle = "#cbd5e1"
  ctx.font = "500 20px 'PingFang SC', 'Inter', system-ui, sans-serif"
  ctx.fillText("专属短邀请码", width / 2, 646)

  ctx.fillStyle = "#ffffff"
  ctx.font = "700 66px 'JetBrains Mono', 'SF Mono', monospace"
  ctx.fillText(options.inviteCode, width / 2, 732)

  ctx.fillStyle = "#f9dfa0"
  ctx.font = "500 18px 'PingFang SC', 'Inter', system-ui, sans-serif"
  ctx.fillText(`邀请人 UID ${options.userId} · 注册即享专属返佣权益`, width / 2, 784)

  // Bottom QR Card
  drawRoundedRect(ctx, 76, 872, width - 152, 404, 24)
  ctx.fillStyle = "rgba(15, 23, 42, 0.88)"
  ctx.fill()
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)"
  ctx.lineWidth = 1.2
  ctx.stroke()

  const qrSize = 248
  const qrCanvas = await createQrCanvas(link, qrSize)
  const qrBoxX = 116
  const qrBoxY = 950
  drawRoundedRect(ctx, qrBoxX - 14, qrBoxY - 14, qrSize + 28, qrSize + 28, 18)
  ctx.fillStyle = "#ffffff"
  ctx.fill()
  ctx.drawImage(qrCanvas, qrBoxX, qrBoxY, qrSize, qrSize)

  ctx.textAlign = "left"
  const textX = qrBoxX + qrSize + 48
  ctx.fillStyle = "#f8fafc"
  ctx.font = "700 30px 'PingFang SC', 'Inter', system-ui, sans-serif"
  ctx.fillText("扫码加入 AETERN", textX, 1008)

  ctx.fillStyle = "#94a3b8"
  ctx.font = "400 20px 'PingFang SC', 'Inter', system-ui, sans-serif"
  ctx.fillText("使用手机相机或浏览器扫码", textX, 1054)
  ctx.fillText("直达专属邀请注册页面", textX, 1088)

  ctx.fillStyle = "rgba(45, 212, 191, 0.12)"
  const linkFont = "500 15px 'JetBrains Mono', monospace"
  ctx.font = linkFont
  const maxLineWidth = 340
  const linkLines: string[] = []
  let currentLine = ""
  for (const ch of link) {
    const candidate = currentLine + ch
    if (ctx.measureText(candidate).width > maxLineWidth && currentLine) {
      linkLines.push(currentLine)
      currentLine = ch
    } else {
      currentLine = candidate
    }
  }
  if (currentLine) linkLines.push(currentLine)
  const lineHeight = 22
  const boxHeight = Math.max(54, linkLines.length * lineHeight + 24)
  drawRoundedRect(ctx, textX, 1116, 372, boxHeight, 12)
  ctx.fill()
  ctx.strokeStyle = "rgba(94, 234, 212, 0.28)"
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = "#5eead4"
  ctx.font = linkFont
  linkLines.forEach((lineText, idx) => {
    ctx.fillText(lineText, textX + 16, 1142 + idx * lineHeight)
  })

  ctx.fillStyle = "#64748b"
  ctx.font = "400 15px 'PingFang SC', system-ui, sans-serif"
  ctx.fillText("AETERN · High-Performance Exchange & Derivatives", 76, 1306)

  return canvas.toDataURL("image/png")
}

export async function downloadInvitationPoster(options: PosterOptions): Promise<void> {
  const dataUrl = await renderInvitationPoster(options)
  const anchor = document.createElement("a")
  anchor.href = dataUrl
  anchor.download = `aetern-invite-${options.inviteCode}.png`
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}
