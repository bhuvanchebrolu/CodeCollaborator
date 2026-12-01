const PARTICIPANT_COLORS = [
  "#60a5fa", // sky blue
  "#a78bfa", // violet
  "#34d399", // emerald
  "#f472b6", // pink
  "#fbbf24", // amber
  "#38bdf8", // cyan
  "#fb7185", // rose
  "#4ade80", // green
  "#c084fc", // purple
  "#f97316"  // orange
];

export function getParticipantColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash * 31 + userId.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % PARTICIPANT_COLORS.length;
  return PARTICIPANT_COLORS[index] ?? "#60a5fa";
}
