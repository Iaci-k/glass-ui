"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"

type Word = { text: string; start_ms: number; end_ms?: number }
type LyricLine = { text: string; start_ms: number; end_ms?: number; words?: Word[] }

declare global {
  interface Window { jsyaml?: { load: (source: string, options?: object) => any } }
}

const timeLabel = (value: number) => {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0
  return `${Math.floor(safe / 60)}:${String(Math.floor(safe % 60)).padStart(2, "0")}`
}

function parseLrc(source: string): LyricLine[] {
  const lines: LyricLine[] = []
  for (const raw of source.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)]
    const text = raw.replace(/\[[^\]]*\]/g, "").trim()
    for (const stamp of stamps) {
      const fraction = stamp[3] ? Number("0." + stamp[3]) : 0
      lines.push({ text, start_ms: Math.round((Number(stamp[1]) * 60 + Number(stamp[2]) + fraction) * 1000) })
    }
  }
  lines.sort((a, b) => a.start_ms - b.start_ms)
  lines.forEach((line, index) => { line.end_ms = lines[index + 1]?.start_ms ?? line.start_ms + 4000 })
  return lines.filter(line => line.text)
}

export default function MusicPage() {
  const audioRef = useRef<HTMLAudioElement>(null)
  const audioUrlRef = useRef<string | null>(null)
  const [songName, setSongName] = useState("เลือกเพลงเพื่อเริ่มฟัง")
  const [audioReady, setAudioReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [lyrics, setLyrics] = useState<LyricLine[]>([])
  const [plainLyrics, setPlainLyrics] = useState("")
  const [status, setStatus] = useState("รองรับ MP3 และเนื้อเพลง .LRC / .TXT / Lyricsfile YAML")
  const [fullScreen, setFullScreen] = useState(false)
  const [yamlReady, setYamlReady] = useState(false)

  useEffect(() => {
    if (window.jsyaml) { setYamlReady(true); return }
    const script = document.createElement("script")
    script.src = "https://cdn.jsdelivr.net/npm/js-yaml@4.1.0/dist/js-yaml.min.js"
    script.async = true
    script.onload = () => setYamlReady(true)
    script.onerror = () => setStatus("โหลดตัวอ่าน YAML ไม่สำเร็จ — ยังสามารถใช้ไฟล์ LRC และ TXT ได้")
    document.head.appendChild(script)
    return () => { script.onload = null }
  }, [])

  useEffect(() => () => {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
  }, [])

  const activeIndex = useMemo(() => {
    let found = -1
    lyrics.forEach((line, index) => {
      if (line.start_ms / 1000 <= current && (line.end_ms == null || line.end_ms / 1000 >= current)) found = index
    })
    return found
  }, [lyrics, current])

  const chooseAudio = (file?: File) => {
    if (!file) return
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
    const url = URL.createObjectURL(file)
    audioUrlRef.current = url
    const audio = audioRef.current
    if (!audio) return
    audio.pause()
    audio.src = url
    audio.load()
    setSongName(file.name.replace(/\.[^.]+$/, ""))
    setAudioReady(true)
    setPlaying(false)
    setCurrent(0)
    setStatus("เพิ่มเพลงแล้ว กดเล่นเพื่อเริ่มต้น")
  }

  const chooseLyrics = async (file?: File) => {
    if (!file) return
    try {
      const source = await file.text()
      const ext = file.name.toLowerCase()
      if (ext.endsWith(".lrc")) {
        const parsed = parseLrc(source)
        if (!parsed.length) throw new Error("ไม่พบเนื้อเพลงที่มีเวลาในไฟล์ LRC")
        setLyrics(parsed); setPlainLyrics("")
        setStatus(`โหลดเนื้อเพลงสำเร็จ • ${parsed.length} บรรทัด`)
      } else if (ext.endsWith(".yaml") || ext.endsWith(".yml")) {
        if (!window.jsyaml) throw new Error("ตัวอ่าน YAML ยังไม่พร้อม กรุณารอสักครู่แล้วเลือกไฟล์อีกครั้ง")
        const doc = window.jsyaml.load(source, { schema: window.jsyaml ? undefined : undefined })
        if (!doc || doc.version !== "1.0" || !Array.isArray(doc.lines)) throw new Error("รูปแบบ Lyricsfile YAML ไม่ถูกต้อง")
        const parsed = doc.lines as LyricLine[]
        setLyrics(parsed); setPlainLyrics(typeof doc.plain === "string" ? doc.plain : "")
        if (doc.metadata?.title) setSongName(doc.metadata.title)
        setStatus(`โหลด Lyricsfile สำเร็จ • ${parsed.length} บรรทัด`)
      } else {
        setLyrics([]); setPlainLyrics(source)
        setStatus("โหลดเนื้อเพลง TXT แล้ว • ไม่มีเวลา จึงไม่สามารถซิงก์ตามเพลงได้")
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "อ่านไฟล์เนื้อเพลงไม่สำเร็จ")
    }
  }

  const togglePlay = async () => {
    const audio = audioRef.current
    if (!audio || !audioReady) return
    if (audio.paused) {
      try { await audio.play(); setPlaying(true) } catch { setStatus("Safari ไม่สามารถเริ่มเล่นได้ ลองแตะปุ่มเล่นอีกครั้ง") }
    } else { audio.pause(); setPlaying(false) }
  }

  const seek = (value: number) => {
    const audio = audioRef.current
    if (!audio || !Number.isFinite(audio.duration)) return
    audio.currentTime = value
    setCurrent(value)
  }

  const renderLine = (line: LyricLine, index: number) => (
    <button key={index} onClick={() => seek(line.start_ms / 1000)} className={`block w-full rounded-xl px-3 py-3 text-center text-base transition-all duration-500 ${index === activeIndex ? "scale-[1.025] text-white opacity-100 drop-shadow-[0_0_14px_rgba(116,224,255,.35)]" : "text-slate-400 opacity-40 hover:opacity-80"}`}>
      {line.words?.length ? line.words.map((word, wordIndex) => {
        const next = line.words?.[wordIndex + 1]
        const end = word.end_ms ?? next?.start_ms ?? line.end_ms ?? word.start_ms + 450
        const active = current * 1000 >= word.start_ms && current * 1000 < end
        const done = current * 1000 >= end
        return <span key={wordIndex} className={active ? "inline-block scale-110 bg-gradient-to-r from-white via-cyan-200 to-violet-200 bg-clip-text font-extrabold text-transparent drop-shadow-[0_0_12px_rgba(103,220,255,.8)]" : done ? "text-sky-200/80" : "text-slate-400/50"}>{word.text}</span>
      }) : line.text}
    </button>
  )

  return (
    <main className="relative min-h-screen overflow-hidden px-4 py-8 text-white sm:px-8">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-40 top-10 h-96 w-96 rounded-full bg-cyan-400/10 blur-[120px]" />
        <div className="absolute -right-40 top-1/3 h-[30rem] w-[30rem] rounded-full bg-violet-500/10 blur-[140px]" />
      </div>
      <div className="relative z-10 mx-auto max-w-5xl">
        <header className="mb-8 flex items-center justify-between">
          <Link href="/" className="text-sm text-slate-400 transition hover:text-white">← Glass UI</Link>
          <span className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-xs text-emerald-200">GLASS MUSIC · BETA</span>
        </header>

        <section className="glass-panel mx-auto max-w-3xl rounded-[2rem] p-5 sm:p-9">
          <div className="mb-7 text-center">
            <p className="text-xs font-semibold tracking-[.32em] text-cyan-200/70">YOUR PERSONAL MUSIC SPACE</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">Glass <span className="text-gradient">Music</span></h1>
            <p className="mt-3 text-sm text-slate-400">เสียงเพลงของคุณ ในพื้นที่ที่ออกแบบมาเพื่อคุณ</p>
          </div>

          <div className="mx-auto mb-7 flex aspect-square max-w-[270px] items-center justify-center overflow-hidden rounded-[2rem] border border-white/15 bg-gradient-to-br from-cyan-300/20 via-indigo-400/10 to-violet-500/20 shadow-[0_24px_80px_rgba(0,0,0,.4),inset_0_1px_0_rgba(255,255,255,.12)]">
            <div className="text-center">
              <div className="mb-3 text-7xl opacity-90">♫</div>
              <div className="text-xs tracking-[.25em] text-cyan-100/60">NOW PLAYING</div>
            </div>
          </div>

          <div className="text-center">
            <h2 className="truncate text-xl font-semibold">{songName}</h2>
            <p className="mt-1 text-xs text-slate-400">{status}</p>
          </div>

          <div className="my-6 flex flex-wrap justify-center gap-3">
            <label className="cursor-pointer rounded-2xl border border-white/15 bg-white/[0.06] px-4 py-3 text-sm text-slate-100 transition hover:bg-white/10">
              ♫ เพิ่มเพลง MP3
              <input className="hidden" type="file" accept="audio/*,.mp3,.m4a,.wav,.flac,.ogg,.aac" onChange={e => chooseAudio(e.target.files?.[0])} />
            </label>
            <label className="cursor-pointer rounded-2xl border border-cyan-200/20 bg-cyan-200/10 px-4 py-3 text-sm text-cyan-100 transition hover:bg-cyan-200/15">
              ☷ เพิ่มเนื้อเพลง
              <input className="hidden" type="file" accept=".lrc,.txt,.yaml,.yml" onChange={e => chooseLyrics(e.target.files?.[0])} />
            </label>
          </div>

          <div className="mb-4">
            <input aria-label="ตำแหน่งเพลง" type="range" min={0} max={duration || 1} step="0.1" value={Math.min(current, duration || 1)} onChange={e => seek(Number(e.target.value))} className="w-full accent-cyan-200" />
            <div className="flex justify-between text-xs tabular-nums text-slate-400"><span>{timeLabel(current)}</span><span>{timeLabel(duration)}</span></div>
          </div>

          <div className="flex items-center justify-center gap-6">
            <button onClick={() => seek(Math.max(0, current - 10))} className="rounded-full border border-white/10 bg-white/[0.05] px-4 py-3 text-sm text-slate-200">↶ 10</button>
            <button onClick={togglePlay} disabled={!audioReady} className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-cyan-100 to-violet-200 text-2xl font-bold text-slate-950 shadow-[0_0_35px_rgba(103,220,255,.25)] transition hover:scale-105 disabled:opacity-30">{playing ? "Ⅱ" : "▶"}</button>
            <button onClick={() => seek(Math.min(duration || current + 10, current + 10))} className="rounded-full border border-white/10 bg-white/[0.05] px-4 py-3 text-sm text-slate-200">10 ↷</button>
          </div>

          <div className="mt-9 border-t border-white/10 pt-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-medium">Lyrics</h3>
              <button onClick={() => setFullScreen(true)} disabled={!lyrics.length} className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-2 text-xs text-slate-300 disabled:opacity-30">เต็มหน้าจอ</button>
            </div>
            {lyrics.length ? <div className="max-h-[36vh] space-y-1 overflow-y-auto py-4">{lyrics.map(renderLine)}</div> : <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.025] px-4 py-10 text-center text-sm leading-7 text-slate-500">{plainLyrics || "นำเข้าไฟล์ .LRC เพื่อให้เนื้อเพลงเลื่อนและไฮไลต์ตามเวลา หรือ .TXT สำหรับอ่านข้อความ"}</div>}
          </div>
        </section>
        <p className="mt-6 text-center text-xs text-slate-500">ไฟล์เพลงถูกเล่นในเบราว์เซอร์ของคุณ ไม่ได้อัปโหลดไปยังเซิร์ฟเวอร์</p>
      </div>

      {fullScreen && <section className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-y-auto bg-[#070b13]/95 px-5 py-16 backdrop-blur-2xl">
        <button onClick={() => setFullScreen(false)} className="absolute right-5 top-5 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xl">×</button>
        <div className="mb-8 text-xs tracking-[.3em] text-cyan-200/60">GLASS MUSIC · KARAOKE</div>
        <div className="mb-8 text-center text-sm text-slate-400">{songName}</div>
        {lyrics.map((line, index) => <div key={index} className={index === activeIndex ? "my-3 scale-105 text-center text-3xl font-bold text-white drop-shadow-[0_0_22px_rgba(103,220,255,.6)] sm:text-5xl" : "my-2 text-center text-lg text-slate-500/50 sm:text-2xl"}>{line.text}</div>)}
      </section>}

      <audio ref={audioRef} preload="metadata" onTimeUpdate={e => setCurrent(e.currentTarget.currentTime)} onLoadedMetadata={e => setDuration(e.currentTarget.duration || 0)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    </main>
  )
}
