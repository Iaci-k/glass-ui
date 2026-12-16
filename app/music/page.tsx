"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"

type Word = { text: string; start_ms: number; end_ms?: number }
type LyricLine = { text: string; start_ms: number; end_ms?: number; words?: Word[] }
declare global { interface Window { jsyaml?: { load: (source: string) => any } } }

type TrackMatch = { id: number; trackName: string; artistName: string; albumName?: string; duration?: number; syncedLyrics?: string | null; plainLyrics?: string | null; instrumental?: boolean; hasWordSync?: boolean }

const timeLabel = (value: number) => {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0
  return \`\${Math.floor(safe / 60)}:\${String(Math.floor(safe % 60)).padStart(2, "0")}\`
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

function decodeId3Text(bytes: Uint8Array) {
  if (!bytes.length) return ""
  const encoding = bytes[0]
  const data = bytes.slice(1)
  try {
    if (encoding === 1) return new TextDecoder("utf-16").decode(data).replace(/\0/g, "").trim()
    if (encoding === 2) return new TextDecoder("utf-16be").decode(data).replace(/\0/g, "").trim()
    if (encoding === 3) return new TextDecoder("utf-8").decode(data).replace(/\0/g, "").trim()
    return new TextDecoder("iso-8859-1").decode(data).replace(/\0/g, "").trim()
  } catch { return "" }
}

async function readMp3Tags(file: File): Promise<{ title?: string; artist?: string; album?: string }> {
  const buffer = await file.slice(0, 256 * 1024).arrayBuffer()
  const bytes = new Uint8Array(buffer)
  if (bytes.length < 10 || String.fromCharCode(...bytes.slice(0, 3)) !== "ID3") return {}
  const version = bytes[3]
  const size = (bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9]
  const end = Math.min(bytes.length, 10 + size)
  const tags: { title?: string; artist?: string; album?: string } = {}
  let offset = 10
  while (offset + 10 <= end) {
    const id = String.fromCharCode(...bytes.slice(offset, offset + 4))
    if (!id.trim() || id.charCodeAt(0) === 0) break
    const frameSize = version === 4
      ? (bytes[offset + 4] << 21) | (bytes[offset + 5] << 14) | (bytes[offset + 6] << 7) | bytes[offset + 7]
      : (bytes[offset + 4] << 24) | (bytes[offset + 5] << 16) | (bytes[offset + 6] << 8) | bytes[offset + 7]
    if (frameSize <= 0 || offset + 10 + frameSize > end) break
    const value = decodeId3Text(bytes.slice(offset + 10, offset + 10 + frameSize))
    if (id === "TIT2") tags.title = value
    if (id === "TPE1") tags.artist = value
    if (id === "TALB") tags.album = value
    offset += 10 + frameSize
  }
  return tags
}

export default function MusicPage() {
  const audioRef = useRef<HTMLAudioElement>(null)
  const audioUrlRef = useRef<string | null>(null)
  const [songName, setSongName] = useState("")
  const [artist, setArtist] = useState("")
  const [album, setAlbum] = useState("")
  const [audioReady, setAudioReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [lyrics, setLyrics] = useState<LyricLine[]>([])
  const [plainLyrics, setPlainLyrics] = useState("")
  const [status, setStatus] = useState("เลือกเพลง MP3 แล้วระบบจะลองค้นหาเนื้อเพลงให้อัตโนมัติ")
  const [searching, setSearching] = useState(false)
  const [matches, setMatches] = useState<TrackMatch[]>([])
  const [fullScreen, setFullScreen] = useState(false)
  const [sourceLabel, setSourceLabel] = useState("")
  const lastAutoQuery = useRef("")

  useEffect(() => {
    if (window.jsyaml) return
    const script = document.createElement("script")
    script.src = "https://cdn.jsdelivr.net/npm/js-yaml@4.1.0/dist/js-yaml.min.js"
    script.async = true
    document.head.appendChild(script)
  }, [])

  useEffect(() => {
    if (!audioReady || duration <= 0 || !songName.trim() || !artist.trim()) return
    const key = `${songName.trim().toLowerCase()}|${artist.trim().toLowerCase()}|${Math.round(duration)}`
    if (lastAutoQuery.current === key) return
    lastAutoQuery.current = key
    void searchLyrics(songName, artist, duration)
  }, [audioReady, duration, songName, artist])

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

  const applyLyrics = (track: TrackMatch) => {
    if (track.instrumental) {
      setLyrics([]); setPlainLyrics(""); setStatus("เพลงนี้ถูกระบุว่าเป็นเพลงบรรเลง")
    } else if (track.syncedLyrics) {
      const parsed = parseLrc(track.syncedLyrics)
      setLyrics(parsed); setPlainLyrics("")
      setStatus(parsed.length ? \`พบเนื้อเพลงซิงก์แล้ว • \${parsed.length} บรรทัด\` : "พบเพลง แต่ไม่พบเวลาในเนื้อเพลง")
    } else if (track.plainLyrics) {
      setLyrics([]); setPlainLyrics(track.plainLyrics)
      setStatus("พบเนื้อเพลงแล้ว แต่ฐานข้อมูลไม่มีเวลาซิงก์")
    } else {
      setStatus("พบข้อมูลเพลง แต่ไม่มีเนื้อเพลงให้แสดง")
    }
    setSongName(track.trackName || songName)
    setArtist(track.artistName || artist)
    setAlbum(track.albumName || album)
    setSourceLabel("LRCLIB")
    setMatches([])
  }

  const searchLyrics = async (title = songName, performer = artist, length = duration) => {
    if (!title.trim() || !performer.trim()) {
      setStatus("ใส่ชื่อเพลงและศิลปินก่อนค้นหาเนื้อเพลง")
      return
    }
    setSearching(true); setMatches([]); setStatus("กำลังค้นหาเนื้อเพลงจากฐานข้อมูล…")
    try {
      const params = new URLSearchParams({ track_name: title.trim(), artist_name: performer.trim() })
      if (length > 0) params.set("duration", String(Math.round(length)))
      if (album.trim()) params.set("album_name", album.trim())
      const exact = await fetch(\`https://lrclib.net/api/get?\${params.toString()}\`, { headers: { "Lrclib-Client": "GlassMusic/1.0 (https://github.com/Iaci-k/glass-ui)" } })
      if (exact.ok) {
        const track = await exact.json() as TrackMatch
        applyLyrics(track)
        return
      }
      const broadParams = new URLSearchParams({ track_name: title.trim(), artist_name: performer.trim() })
      const broad = await fetch(\`https://lrclib.net/api/search?\${broadParams.toString()}\`, { headers: { "Lrclib-Client": "GlassMusic/1.0 (https://github.com/Iaci-k/glass-ui)" } })
      if (!broad.ok) throw new Error(broad.status === 429 ? "ค้นหาถี่เกินไป กรุณารอสักครู่แล้วลองใหม่" : "บริการค้นหาเนื้อเพลงขัดข้องชั่วคราว")
      const found = await broad.json() as TrackMatch[]
      const usable = found.filter(item => !item.instrumental && (item.syncedLyrics || item.plainLyrics))
      if (!usable.length) {
        setStatus("ยังไม่พบเนื้อเพลงของเพลงนี้ ลองตรวจชื่อเพลง/ศิลปิน หรือเลือกไฟล์ LRC เอง")
      } else if (usable.length === 1) {
        applyLyrics(usable[0])
      } else {
        setMatches(usable.slice(0, 6))
        setStatus("พบหลายเวอร์ชัน เลือกเวอร์ชันที่ตรงกับเพลงของคุณ")
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "ค้นหาเนื้อเพลงไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง")
    } finally {
      setSearching(false)
    }
  }

  const chooseAudio = async (file?: File) => {
    if (!file) return
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
    const url = URL.createObjectURL(file)
    audioUrlRef.current = url
    const audio = audioRef.current
    if (!audio) return
    audio.pause(); audio.src = url; audio.load()
    const filename = file.name.replace(/\.[^.]+$/, "")
    const split = filename.match(/^(.+?)\s[-–—]\s(.+)$/)
    setSongName(split ? split[2].trim() : filename)
    setArtist(split ? split[1].trim() : "")
    setAlbum("")
    setLyrics([]); setPlainLyrics(""); setMatches([]); setSourceLabel("")
    setAudioReady(true); setPlaying(false); setCurrent(0); setDuration(0)
    setStatus("กำลังอ่านข้อมูลเพลง…")
    try {
      const tags = await readMp3Tags(file)
      if (tags.title) setSongName(tags.title)
      if (tags.artist) setArtist(tags.artist)
      if (tags.album) setAlbum(tags.album)
      setStatus(tags.title || split ? "อ่านข้อมูลเพลงแล้ว พร้อมค้นหาเนื้อเพลง" : "ไม่พบข้อมูลศิลปินใน MP3 — กรอกชื่อศิลปินเพื่อค้นหา")
    } catch {
      setStatus("อ่านชื่อเพลงจากไฟล์แล้ว — ตรวจสอบชื่อศิลปินก่อนค้นหา")
    }
  }

  const chooseLyrics = async (file?: File) => {
    if (!file) return
    try {
      const source = await file.text()
      const ext = file.name.toLowerCase()
      if (ext.endsWith(".lrc")) {
        const parsed = parseLrc(source)
        if (!parsed.length) throw new Error("ไม่พบเนื้อเพลงที่มีเวลาในไฟล์ LRC")
        setLyrics(parsed); setPlainLyrics(""); setSourceLabel("ไฟล์ LRC")
        setStatus(\`โหลดเนื้อเพลงสำเร็จ • \${parsed.length} บรรทัด\`)
      } else if (ext.endsWith(".yaml") || ext.endsWith(".yml")) {
        if (!window.jsyaml) throw new Error("ตัวอ่าน YAML ยังไม่พร้อม กรุณารอสักครู่แล้วเลือกไฟล์อีกครั้ง")
        const doc = window.jsyaml.load(source)
        if (!doc || doc.version !== "1.0" || !Array.isArray(doc.lines)) throw new Error("รูปแบบ Lyricsfile YAML ไม่ถูกต้อง")
        setLyrics(doc.lines as LyricLine[]); setPlainLyrics(typeof doc.plain === "string" ? doc.plain : "")
        if (doc.metadata?.title) setSongName(doc.metadata.title)
        setSourceLabel("Lyricsfile YAML")
        setStatus(\`โหลด Lyricsfile สำเร็จ • \${doc.lines.length} บรรทัด\`)
      } else {
        setLyrics([]); setPlainLyrics(source); setSourceLabel("ไฟล์ TXT")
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

  return (
    <main className="music-shell relative min-h-screen overflow-hidden px-4 pb-16 pt-5 text-white sm:px-8">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="music-orb music-orb-one" />
        <div className="music-orb music-orb-two" />
        <div className="music-orb music-orb-three" />
        <div className="music-grain" />
      </div>
      <div className="relative z-10 mx-auto max-w-6xl">
        <header className="mb-10 flex items-center justify-between">
          <Link href="/" className="group flex items-center gap-2 text-sm text-white/55 transition hover:text-white"><span className="grid h-8 w-8 place-items-center rounded-xl border border-white/10 bg-white/[0.06] transition group-hover:bg-white/10">⌘</span> Glass UI</Link>
          <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.045] px-3 py-1.5 text-[10px] font-semibold tracking-[.2em] text-white/55"><span className="h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-[0_0_12px_#6ee7b7]" /> GLASS MUSIC</div>
        </header>

        <div className="mb-8 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div><p className="mb-2 text-[10px] font-semibold tracking-[.38em] text-cyan-200/65">A NEW WAY TO FEEL MUSIC</p><h1 className="text-4xl font-semibold tracking-[-.055em] sm:text-6xl">Music, <span className="music-gradient">in motion.</span></h1></div>
          <p className="max-w-xs text-sm leading-6 text-white/40">พื้นที่ฟังเพลงส่วนตัว ที่ให้เนื้อเพลงเคลื่อนไหวไปพร้อมกับเสียง</p>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(340px,.9fr)]">
          <section className="music-glass relative overflow-hidden rounded-[2rem] p-5 sm:p-8">
            <div className="absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
            <div className="flex items-center justify-between"><span className="text-[10px] font-semibold tracking-[.25em] text-white/35">NOW PLAYING</span><span className="rounded-full border border-white/10 px-3 py-1 text-[10px] text-white/40">{sourceLabel || "LOCAL PLAYER"}</span></div>
            <div className="mx-auto my-8 flex aspect-square w-full max-w-[340px] items-center justify-center">
              <div className="album-art relative grid h-full w-full place-items-center overflow-hidden rounded-[2rem]">
                <div className="album-ring album-ring-one" /><div className="album-ring album-ring-two" /><div className="album-shine" />
                <div className="relative z-10 text-center"><div className="album-symbol">♫</div><div className="mt-3 text-[9px] font-semibold tracking-[.42em] text-white/50">GLASS SOUND</div></div>
              </div>
            </div>
            <div className="mb-6 text-center"><h2 className="truncate text-2xl font-semibold tracking-tight sm:text-3xl">{songName || "Your next favorite song"}</h2><p className="mt-2 text-sm text-white/45">{artist || "Unknown artist"}</p></div>

            <div className="mb-5">
              <input aria-label="ตำแหน่งเพลง" type="range" min={0} max={duration || 1} step="0.1" value={Math.min(current, duration || 1)} onChange={e => seek(Number(e.target.value))} className="music-range w-full" />
              <div className="mt-2 flex justify-between text-[11px] tabular-nums text-white/35"><span>{timeLabel(current)}</span><span>{timeLabel(duration)}</span></div>
            </div>
            <div className="mb-8 flex items-center justify-center gap-5">
              <button aria-label="ย้อน 10 วินาที" onClick={() => seek(Math.max(0, current - 10))} className="transport-button">↶<small>10</small></button>
              <button aria-label={playing ? "หยุดชั่วคราว" : "เล่น"} onClick={togglePlay} disabled={!audioReady} className="play-button">{playing ? "Ⅱ" : "▶"}</button>
              <button aria-label="ข้าม 10 วินาที" onClick={() => seek(Math.min(duration || current + 10, current + 10))} className="transport-button">↷<small>10</small></button>
            </div>

            <div className="rounded-2xl border border-white/[.08] bg-black/20 p-4">
              <div className="mb-3 flex items-center justify-between"><span className="text-xs font-medium text-white/75">Your library</span><span className="text-[10px] text-white/30">ON THIS DEVICE</span></div>
              <div className="grid grid-cols-2 gap-2">
                <label className="file-tile"><span className="text-lg">＋</span><span>เลือกเพลง</span><input className="hidden" type="file" accept="audio/*,.mp3,.m4a,.wav,.flac,.ogg,.aac" onChange={e => chooseAudio(e.target.files?.[0])} /></label>
                <label className="file-tile"><span className="text-lg">≡</span><span>นำเข้า LRC / TXT</span><input className="hidden" type="file" accept=".lrc,.txt,.yaml,.yml" onChange={e => chooseLyrics(e.target.files?.[0])} /></label>
              </div>
            </div>
          </section>

          <section className="flex min-h-[620px] flex-col gap-5">
            <div className="music-glass rounded-[2rem] p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between"><div><p className="text-[10px] font-semibold tracking-[.25em] text-cyan-200/60">SMART LYRICS</p><h3 className="mt-1 text-xl font-semibold">Find your lyrics</h3></div><span className="rounded-xl bg-cyan-300/10 px-3 py-2 text-lg text-cyan-100">✳</span></div>
              <p className="mb-4 text-xs leading-5 text-white/40">ค้นหาให้อัตโนมัติจากชื่อเพลงและศิลปินในไฟล์ MP3 หรือแก้ไขข้อมูลด้านล่างได้</p>
              <div className="space-y-3">
                <label className="block"><span className="mb-1.5 block text-[10px] text-white/40">TRACK TITLE</span><input value={songName} onChange={e => setSongName(e.target.value)} placeholder="ชื่อเพลง" className="music-input" /></label>
                <label className="block"><span className="mb-1.5 block text-[10px] text-white/40">ARTIST</span><input value={artist} onChange={e => setArtist(e.target.value)} placeholder="ชื่อศิลปิน" className="music-input" /></label>
                <label className="block"><span className="mb-1.5 block text-[10px] text-white/40">ALBUM · OPTIONAL</span><input value={album} onChange={e => setAlbum(e.target.value)} placeholder="ชื่ออัลบั้ม (ถ้ามี)" className="music-input" /></label>
                <button onClick={() => searchLyrics()} disabled={searching || !songName.trim() || !artist.trim()} className="search-button w-full">{searching ? <><span className="search-spinner" /> กำลังค้นหา…</> : "ค้นหาเนื้อเพลงอัตโนมัติ ↗"}</button>
              </div>
              <p className="mt-3 min-h-10 text-xs leading-5 text-white/45" aria-live="polite">{status}</p>
              {matches.length > 0 && <div className="mt-2 space-y-2">{matches.map(item => <button key={item.id} onClick={() => applyLyrics(item)} className="match-row w-full text-left"><span className="block truncate text-sm text-white/85">{item.trackName}</span><span className="mt-1 block truncate text-xs text-white/40">{item.artistName} · {item.albumName || "ไม่ระบุอัลบั้ม"} · {timeLabel(item.duration || 0)}</span></button>)}</div>}
              <p className="mt-3 text-[10px] leading-4 text-white/25">ค้นหาผ่าน LRCLIB · ไม่อัปโหลดไฟล์เสียงของคุณ</p>
            </div>

            <div className="music-glass flex min-h-[260px] flex-1 flex-col overflow-hidden rounded-[2rem] p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between"><div><p className="text-[10px] font-semibold tracking-[.25em] text-violet-200/60">LIVE WORDS</p><h3 className="mt-1 text-xl font-semibold">Lyrics</h3></div><button onClick={() => setFullScreen(true)} disabled={!lyrics.length && !plainLyrics} className="rounded-full border border-white/10 px-3 py-1.5 text-[10px] text-white/55 transition hover:bg-white/10 disabled:opacity-25">เต็มหน้าจอ ↗</button></div>
              {lyrics.length ? <div className="lyrics-window flex-1 space-y-1 overflow-y-auto py-5">{lyrics.map((line, index) => <button key={index} onClick={() => seek(line.start_ms / 1000)} className={\`lyric-line \${index === activeIndex ? "lyric-active" : ""}\`}>{line.words?.length ? line.words.map((word, wordIndex) => { const next = line.words?.[wordIndex + 1]; const end = word.end_ms ?? next?.start_ms ?? line.end_ms ?? word.start_ms + 450; const active = current * 1000 >= word.start_ms && current * 1000 < end; const done = current * 1000 >= end; return <span key={wordIndex} className={active ? "word-active" : done ? "text-cyan-100/75" : ""}>{word.text}</span> }) : line.text}</button>)}</div> : <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-white/10 px-5 text-center text-xs leading-6 text-white/30">{plainLyrics || "เมื่อพบเนื้อเพลง จังหวะและบรรทัดจะปรากฏตรงนี้\\nพร้อมไฮไลต์ตามเวลาเพลง"}</div>}
              <div className="mt-4 flex items-center justify-between border-t border-white/[.07] pt-3 text-[10px] text-white/25"><span>{lyrics.length ? \`\${lyrics.length} timed lines\` : plainLyrics ? "Plain lyrics" : "Waiting for lyrics"}</span><span>SYNC EXPERIENCE</span></div>
            </div>
          </section>
        </div>
        <p className="mt-6 text-center text-[10px] text-white/25">เพลงเล่นจากอุปกรณ์ของคุณ · ไม่ถูกส่งไปยังเซิร์ฟเวอร์ · Lyrics provided by LRCLIB</p>
      </div>

      {fullScreen && <section className="lyrics-fullscreen fixed inset-0 z-50 flex flex-col items-center justify-center overflow-y-auto px-5 py-16">
        <button onClick={() => setFullScreen(false)} className="absolute right-5 top-5 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xl">×</button>
        <div className="mb-3 text-[10px] tracking-[.35em] text-cyan-200/50">GLASS MUSIC · LIVE LYRICS</div><div className="mb-10 text-center text-sm text-white/35">{songName} · {artist}</div>
        {lyrics.length ? lyrics.map((line, index) => <button key={index} onClick={() => seek(line.start_ms / 1000)} className={index === activeIndex ? "fullscreen-line fullscreen-active" : "fullscreen-line"}>{line.text}</button>) : <p className="max-w-2xl whitespace-pre-wrap text-center text-lg leading-8 text-white/70">{plainLyrics}</p>}
      </section>}

      <audio ref={audioRef} preload="metadata" onTimeUpdate={e => setCurrent(e.currentTarget.currentTime)} onLoadedMetadata={e => setDuration(e.currentTarget.duration || 0)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      <style jsx global>{\`
        .music-shell { background: radial-gradient(ellipse at 50% -15%,#182b40 0%,#0a101b 45%,#070a11 100%); }
        .music-orb { position:absolute; border-radius:9999px; filter:blur(100px); opacity:.25; animation:orb-drift 18s ease-in-out infinite alternate; }
        .music-orb-one { width:380px;height:380px;top:8%;left:-180px;background:#26c6da; }
        .music-orb-two { width:480px;height:480px;right:-220px;top:25%;background:#7255d9;animation-delay:-6s; }
        .music-orb-three { width:300px;height:300px;bottom:-120px;left:38%;background:#287ca9;animation-delay:-11s; }
        .music-grain { position:absolute;inset:0;opacity:.1;pointer-events:none;background-image:url("data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.22'/%3E%3C/svg%3E"); }
        .music-gradient { background:linear-gradient(100deg,#fff 5%,#a6e9f4 48%,#b5a2ff 95%);background-clip:text;color:transparent; }
        .music-glass { position:relative;border:1px solid rgba(210,230,255,.105);background:linear-gradient(145deg,rgba(255,255,255,.075),rgba(255,255,255,.022));box-shadow:0 28px 90px rgba(0,0,0,.28),inset 0 1px rgba(255,255,255,.08);backdrop-filter:blur(28px);-webkit-backdrop-filter:blur(28px); }
        .album-art { background:radial-gradient(circle at 50% 40%,rgba(106,213,231,.32),transparent 28%),radial-gradient(circle at 75% 78%,rgba(145,105,255,.34),transparent 36%),linear-gradient(145deg,#172e42,#101321 55%,#252044);border:1px solid rgba(255,255,255,.15);box-shadow:0 35px 75px rgba(0,0,0,.45),inset 0 1px rgba(255,255,255,.18); }
        .album-ring { position:absolute;border:1px solid rgba(207,245,255,.14);border-radius:50%;aspect-ratio:1; }
        .album-ring-one { width:72%;animation:spin-slow 32s linear infinite;box-shadow:0 0 45px rgba(91,218,242,.08); }
        .album-ring-two { width:48%;border-style:dashed;animation:spin-slow 24s linear infinite reverse; }
        .album-shine { position:absolute;inset:-50%;background:linear-gradient(110deg,transparent 40%,rgba(255,255,255,.09) 50%,transparent 60%);transform:translateX(-45%);animation:shine 7s ease-in-out infinite; }
        .album-symbol { font-size:clamp(76px,13vw,120px);line-height:1;color:rgba(235,250,255,.9);text-shadow:0 0 45px rgba(111,225,255,.55);animation:symbol-float 4s ease-in-out infinite; }
        .music-range { height:4px;appearance:none;border-radius:99px;background:linear-gradient(90deg,#8ce7ec,#a89aff);outline:none; }
        .music-range::-webkit-slider-thumb { appearance:none;width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 0 14px #83e5f5; }
        .transport-button { display:flex;align-items:center;gap:2px;color:rgba(255,255,255,.65);font-size:26px;transition:color .2s; }.transport-button:hover{color:#fff}.transport-button small{font-size:9px}
        .play-button { width:66px;height:66px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(145deg,#e2fbff,#a6b9ff);color:#111827;font-size:23px;box-shadow:0 0 0 8px rgba(174,230,255,.07),0 10px 45px rgba(102,203,245,.25);transition:transform .25s,box-shadow .25s; }.play-button:hover{transform:scale(1.06);box-shadow:0 0 0 11px rgba(174,230,255,.09),0 12px 55px rgba(102,203,245,.35)}.play-button:disabled{opacity:.25}
        .file-tile { display:flex;align-items:center;justify-content:center;gap:9px;border:1px solid rgba(255,255,255,.1);border-radius:13px;padding:12px 8px;background:rgba(255,255,255,.035);font-size:11px;color:rgba(255,255,255,.68);cursor:pointer;transition:.2s; }.file-tile:hover{background:rgba(255,255,255,.09);border-color:rgba(160,225,255,.25)}
        .music-input { width:100%;border:1px solid rgba(255,255,255,.1);border-radius:12px;background:rgba(0,0,0,.2);padding:11px 13px;color:white;font-size:13px;outline:none;transition:border .2s,background .2s; }.music-input:focus{border-color:rgba(126,221,242,.55);background:rgba(0,0,0,.3)}.music-input::placeholder{color:rgba(255,255,255,.22)}
        .search-button { display:flex;align-items:center;justify-content:center;gap:9px;border-radius:12px;padding:13px;background:linear-gradient(100deg,#c5f5f6,#b9b2ff);color:#101827;font-size:12px;font-weight:700;transition:transform .2s,filter .2s; }.search-button:hover{transform:translateY(-1px);filter:brightness(1.07)}.search-button:disabled{opacity:.4;cursor:not-allowed}
        .search-spinner { width:13px;height:13px;border:2px solid rgba(15,23,42,.25);border-top-color:#172033;border-radius:50%;animation:spin-slow .7s linear infinite; }
        .match-row { border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:11px 12px;background:rgba(255,255,255,.035);transition:background .2s; }.match-row:hover{background:rgba(255,255,255,.09)}
        .lyric-line { display:block;width:100%;padding:9px 5px;text-align:center;font-size:clamp(14px,2vw,18px);font-weight:550;line-height:1.65;color:rgba(211,225,244,.34);transition:transform .45s,color .45s,text-shadow .45s; }.lyric-active { transform:scale(1.035);color:#f4fdff;text-shadow:0 0 24px rgba(107,220,255,.5); }.word-active{color:#b9f5ff;text-shadow:0 0 15px rgba(111,222,255,.9); }
        .lyrics-window { mask-image:linear-gradient(transparent,black 12%,black 88%,transparent); }
        .lyrics-fullscreen { background:radial-gradient(ellipse at 50% 0%,#1a3046,#080c15 68%);backdrop-filter:blur(30px); }
        .fullscreen-line { margin:7px 0;max-width:900px;text-align:center;font-size:clamp(17px,3vw,30px);font-weight:600;line-height:1.5;color:rgba(255,255,255,.28);transition:all .45s; }.fullscreen-active{color:white;transform:scale(1.045);text-shadow:0 0 28px rgba(103,220,255,.65)}
        @keyframes orb-drift{to{transform:translate3d(50px,-35px,0) scale(1.12)}}@keyframes spin-slow{to{transform:rotate(360deg)}}@keyframes shine{0%,20%{transform:translateX(-65%)}70%,100%{transform:translateX(65%)}}@keyframes symbol-float{50%{transform:translateY(-8px) scale(1.04)}}
        @media(prefers-reduced-motion:reduce){.music-orb,.album-ring,.album-shine,.album-symbol{animation:none!important}.lyric-line,.fullscreen-line{transition:none!important}}
      \`}</style>
    </main>
  )
}
