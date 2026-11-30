// 은종 소리. 녹음 파일 없이 사인파 몇 개를 겹쳐서 '딸랑' 소리를 만든다.
let context: AudioContext | null = null

/** 종의 배음: [기본음에 대한 비율, 크기, 사라지는 시간(초)] */
export const PARTIALS: [number, number, number][] = [[1, 1, 1.6], [2.76, 0.55, 1.0], [5.4, 0.3, 0.6], [8.93, 0.16, 0.35]]

/** 클릭 같은 사용자 동작 안에서 불러야 브라우저가 소리를 낸다. 두 번 울려 '딸랑'이 된다. */
export function ringBell() {
  context ??= new AudioContext()
  void context.resume()
  for (const [delay, base] of [[0, 1568], [0.19, 1319]] as const) {
    const start = context.currentTime + delay
    for (const [ratio, volume, decay] of PARTIALS) {
      const tone = context.createOscillator()
      const gain = context.createGain()
      tone.type = 'sine'
      tone.frequency.value = base * ratio
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.14 * volume, start + 0.008)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + decay)
      tone.connect(gain).connect(context.destination)
      tone.start(start)
      tone.stop(start + decay + 0.05)
    }
  }
}
