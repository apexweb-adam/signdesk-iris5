import { useEffect, useRef, useState } from 'react';

const MAX_SECONDS = 30;
type Phase = 'off' | 'starting' | 'ready' | 'count' | 'recording' | 'denied';

const mimeType = () => ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));

/** Average brightness of the frame, 0 to 255. Dim hands are the most common reason a clip fails. */
function brightness(video: HTMLVideoElement, canvas: HTMLCanvasElement): number {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context || !video.videoWidth) return 128;
  canvas.width = 32;
  canvas.height = 24;
  context.drawImage(video, 0, 0, 32, 24);
  const { data } = context.getImageData(0, 0, 32, 24);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!;
  return sum / (data.length / 4);
}

export function Recorder({ onClip }: { onClip: (blob: Blob) => void }) {
  const [phase, setPhase] = useState<Phase>('off');
  const [count, setCount] = useState(3);
  const [elapsed, setElapsed] = useState(0);
  const [dark, setDark] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (recorder.current?.state === 'recording') recorder.current.stop();
      stream.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const open = async () => {
    setPhase('starting');
    try {
      // 640x480 is what Sign-Speak recommends. No audio: SignDesk never opens the microphone.
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: 'user' },
      });
      if (!mounted.current) return media.getTracks().forEach((track) => track.stop());
      stream.current = media;
      if (video.current) video.current.srcObject = media;
      setPhase('ready');
    } catch {
      if (mounted.current) setPhase('denied');
    }
  };

  const record = () => {
    if (!stream.current) return;
    const chunks: Blob[] = [];
    const type = mimeType();
    const active = new MediaRecorder(stream.current, { ...(type && { mimeType: type }), videoBitsPerSecond: 2_000_000 });
    active.ondataavailable = (event) => event.data.size && chunks.push(event.data);
    active.onstop = () => mounted.current && onClip(new Blob(chunks, { type: active.mimeType.split(';')[0] }));
    recorder.current = active;
    active.start(1000);
    setElapsed(0);
    setPhase('recording');
  };

  useEffect(() => {
    if (phase !== 'count') return;
    const timer = setTimeout(() => (count > 1 ? setCount(count - 1) : record()), 1000);
    return () => clearTimeout(timer);
  }, [phase, count]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = setInterval(() => setElapsed((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (elapsed >= MAX_SECONDS && recorder.current?.state === 'recording') recorder.current.stop();
  }, [elapsed]);

  useEffect(() => {
    if (phase !== 'ready') return;
    const canvas = document.createElement('canvas');
    const timer = setInterval(() => video.current && setDark(brightness(video.current, canvas) < 55), 800);
    return () => clearInterval(timer);
  }, [phase]);

  return (
    <div className="recorder">
      <div className={`stage ${phase}`}>
        <video ref={video} autoPlay muted playsInline aria-label="Your camera" />
        {(phase === 'ready' || phase === 'count') && (
          <svg className="guide" viewBox="0 0 640 480" aria-hidden="true">
            <rect x="70" y="24" width="500" height="440" rx="28" />
            <ellipse cx="320" cy="130" rx="62" ry="78" />
            <path d="M170 440c0-120 50-190 150-190s150 70 150 190" />
          </svg>
        )}
        {phase === 'count' && <p className="count" role="status">{count}</p>}
        {phase === 'recording' && (
          <p className="rec" role="status">
            <span className="sr">Recording. </span>
            <progress max={MAX_SECONDS} value={elapsed} aria-label="Recording time" />
            <strong>{MAX_SECONDS - elapsed}</strong>
          </p>
        )}
        {(phase === 'off' || phase === 'starting') && (
          <button type="button" className="primary" onClick={open} disabled={phase === 'starting'}>
            {phase === 'starting' ? 'Opening the camera…' : 'Turn on the camera'}
          </button>
        )}
        {phase === 'denied' && (
          <p className="notice" role="alert">
            The camera is off or blocked. Allow it in your browser settings, or upload a video.
            <button type="button" onClick={open}>Try again</button>
          </p>
        )}
      </div>
      {phase === 'ready' && (
        <>
          <p className={dark ? 'tip warn' : 'tip'} role="status">
            {dark ? 'It is dark. Add light so your hands are clear.' : 'Fit your head and both hands inside the box.'}
          </p>
          <button type="button" className="primary big" onClick={() => { setCount(3); setPhase('count'); }}>Start signing</button>
        </>
      )}
      {phase === 'count' && <button type="button" onClick={() => setPhase('ready')}>Stop the countdown</button>}
      {phase === 'recording' && <button type="button" className="stop big" onClick={() => recorder.current?.stop()}>I am done signing</button>}
      <p className="note">Video only, no sound. The clip goes to IRIS 5 for translation and is not saved on this device.</p>
    </div>
  );
}
