import { Check, ChevronRight, ShieldAlert, ShieldCheck } from "lucide-react"
import type { SecurityScore, SecurityScoreItem } from "../../api/socialApi"
import { useLocale } from "../../i18n"
import "./SecurityScoreBar.css"

type SecurityScoreBarProps = {
  readonly score: SecurityScore | null
  readonly currentPath: "/user/profile" | "/account/security"
  readonly onSelectItem?: (item: SecurityScoreItem) => void
}

export function SecurityScoreBar({ score, currentPath, onSelectItem }: SecurityScoreBarProps) {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")

  if (!score) {
    return (
      <section
        className="sec-score-bar is-loading"
        aria-busy="true"
        aria-label={isZh ? "账户安全分" : "Account security score"}
      >
        <div className="sec-score-skeleton" />
      </section>
    )
  }

  const tone = score.level === "HIGH" ? "high" : score.level === "MEDIUM" ? "medium" : "low"
  const levelLabel =
    score.level === "HIGH"
      ? isZh
        ? "高"
        : "High"
      : score.level === "MEDIUM"
        ? isZh
          ? "中"
          : "Medium"
        : isZh
          ? "低"
          : "Low"
  const pct = Math.max(0, Math.min(100, Math.round((score.score / (score.maxScore || 100)) * 100)))

  return (
    <section
      className={`sec-score-bar tone-${tone}`}
      aria-label={isZh ? "账户安全分" : "Account security score"}
    >
      <div className="sec-score-head">
        <div className="sec-score-title-group">
          <span className="sec-score-icon" aria-hidden="true">
            {score.level === "LOW" ? <ShieldAlert size={16} /> : <ShieldCheck size={16} />}
          </span>
          <strong>{isZh ? "账户安全分" : "Account Security Score"}</strong>
          <span className="sec-score-level-pill">
            {isZh ? `安全等级 · ${levelLabel}` : levelLabel}
          </span>
        </div>
        <div className="sec-score-value-group">
          <span className="sec-score-num">{score.score}</span>
          <span className="sec-score-max">/ {score.maxScore}</span>
          <span className="sec-score-count">
            {score.completedCount}/{score.totalCount}
          </span>
        </div>
      </div>

      <div
        className="sec-score-track"
        role="progressbar"
        aria-valuenow={score.score}
        aria-valuemin={0}
        aria-valuemax={score.maxScore}
      >
        <div className="sec-score-fill" style={{ width: `${pct}%` }} />
      </div>

      <div className="sec-score-items">
        {score.items.map((item) => {
          const title = isZh ? item.titleZh : item.titleEn
          if (item.completed) {
            return (
              <span className="sec-score-chip is-done" key={item.code}>
                <Check size={12} aria-hidden="true" />
                <span>{title}</span>
              </span>
            )
          }
          if (onSelectItem && item.actionPath === currentPath) {
            return (
              <button
                type="button"
                className="sec-score-chip is-pending"
                key={item.code}
                onClick={() => onSelectItem(item)}
              >
                <span>{title}</span>
                <span className="sec-score-weight">+{item.weight}</span>
                <ChevronRight size={12} aria-hidden="true" />
              </button>
            )
          }
          if (item.actionPath !== currentPath) {
            return (
              <a className="sec-score-chip is-pending" href={item.actionPath} key={item.code}>
                <span>{title}</span>
                <span className="sec-score-weight">+{item.weight}</span>
                <ChevronRight size={12} aria-hidden="true" />
              </a>
            )
          }
          return (
            <span className="sec-score-chip is-pending is-static" key={item.code}>
              <span>{title}</span>
              <span className="sec-score-weight">+{item.weight}</span>
            </span>
          )
        })}
      </div>
    </section>
  )
}
