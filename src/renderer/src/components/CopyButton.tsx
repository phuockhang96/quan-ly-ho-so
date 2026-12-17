import { useState, type MouseEvent, type ReactElement } from 'react'
import { Check, Copy } from 'lucide-react'

interface CopyButtonProps {
  value: string | number | null | undefined
  label: string
  showText?: boolean
  className?: string
}

export function CopyButton({
  value,
  label,
  showText = false,
  className = ''
}: CopyButtonProps): ReactElement | null {
  const [copied, setCopied] = useState(false)

  if (value === null || value === undefined) return null
  const text = String(value).trim()
  if (!text || text === '—') return null

  const handleCopy = async (e: MouseEvent<HTMLButtonElement>): Promise<void> => {
    e.stopPropagation()
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    }
  }

  return (
    <button
      type="button"
      onClick={(e) => void handleCopy(e)}
      aria-label={copied ? `Đã sao chép ${label}` : `Sao chép ${label}`}
      title={copied ? 'Đã sao chép' : `Sao chép ${label}`}
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors duration-150 ${
        copied
          ? 'bg-emerald-50 text-accent'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      } ${className}`}
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
          {showText && <span>Đã chép</span>}
        </>
      ) : (
        <>
          <Copy className="h-3 w-3 shrink-0" aria-hidden="true" />
          {showText && <span>Copy</span>}
        </>
      )}
    </button>
  )
}
