import { useEffect, useRef, useState } from 'react'
import { segmentText } from '../presentation'

// Some replies arrive as a single line. Only break at clear list markers, not price ranges or descriptions.
function breakListItems(text: string) {
  return text
    .replace(/(\S)[ \t]+(?=•[ \t]|[-*][ \t]+(?:\p{Extended_Pictographic}|\*\*))/gu, '$1\n')
    .replace(/([:;.!?…])[ \t]+(?=[-*][ \t]+\S)/g, '$1\n')
}

// Match complete emphasis pairs before clipping so the reveal doesn't flash literal asterisks.
function renderReply(text: string, remaining = text.length) {
  return text.split(/(\*\*[^*\r\n]+\*\*)/).map((part, index) => {
    const shown = part.slice(0, remaining)
    remaining -= shown.length
    if (!shown) return null
    return index % 2 ? <strong key={index}>{shown.slice(2, part.length - 2)}</strong> : shown
  })
}

export function StreamingMessage({ text: rawText, animate, complete, onAdvance }: {
  text: string; animate: boolean; complete: boolean; onAdvance?: () => void;
}) {
  const text = breakListItems(rawText)
  const [visible, setVisible] = useState(animate ? '' : text)
  const visibleRef = useRef(visible)
  useEffect(() => {
    const target = segmentText(text)
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const reveal = () => {
      const current = visibleRef.current
      const count = text.startsWith(current) ? segmentText(current).length : 0
      const remaining = target.length - count
      const immediate = !animate || query?.matches || document.visibilityState === 'hidden' || target.length <= 60
      const next = immediate ? text : target.slice(0, count + Math.max(4, Math.ceil(remaining / 8))).join('')
      visibleRef.current = next
      setVisible(next)
      onAdvance?.()
      if (next === text) clearInterval(timer)
    }
    const timer = window.setInterval(reveal, 40)
    query?.addEventListener?.('change', reveal)
    document.addEventListener('visibilitychange', reveal)
    return () => {
      clearInterval(timer)
      query?.removeEventListener?.('change', reveal)
      document.removeEventListener('visibilitychange', reveal)
    }
  }, [text, animate, onAdvance])
  return <>
    <span aria-hidden="true" className="whitespace-pre-line">{renderReply(text, visible.length)}</span>
    {animate && visible !== text && <span aria-hidden="true" className="ml-0.5 inline-block h-3 w-1.5 bg-[#234386] motion-safe:animate-pulse" />}
    <span className="sr-only" aria-live="polite" aria-atomic="true">{complete ? renderReply(text) : ''}</span>
  </>
}
