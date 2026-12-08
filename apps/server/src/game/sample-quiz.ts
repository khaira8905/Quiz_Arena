/**
 * The sample quiz: seeded for a fresh install's first admin, and used by the guest demo.
 */
export const SAMPLE_QUIZ_TITLE = "CS Showdown: Warm-up Round";
export const SAMPLE_QUIZ_DESCRIPTION =
  "A fast eight-question opener for tech events. Mixed difficulty, two true/false breathers.";

export const SAMPLE_QUESTIONS: {
  text: string;
  type?: "TRUE_FALSE";
  options: string[];
  correct: number;
  time?: number;
  explanation?: string;
}[] = [
  {
    text: "Which data structure gives O(1) average lookup by key?",
    options: ["Linked list", "Hash table", "Binary heap", "Stack"],
    correct: 1,
    explanation: "Hash tables map keys to buckets directly; collisions are rare on average.",
  },
  {
    text: "HTTP status 404 means the server could not find the requested resource.",
    type: "TRUE_FALSE",
    options: ["True", "False"],
    correct: 0,
    time: 10,
  },
  {
    text: "What does the 'S' in HTTPS stand for?",
    options: ["Server", "Secure", "Socket", "Session"],
    correct: 1,
    time: 15,
  },
  {
    text: "Which sorting algorithm has the best worst-case time complexity?",
    options: ["Quick sort", "Bubble sort", "Merge sort", "Insertion sort"],
    correct: 2,
    explanation: "Merge sort is O(n log n) in every case; quick sort degrades to O(n²).",
  },
  {
    text: "Git was originally written by Linus Torvalds.",
    type: "TRUE_FALSE",
    options: ["True", "False"],
    correct: 0,
    time: 10,
  },
  {
    text: "Which protocol keeps a full-duplex connection open between browser and server?",
    options: ["FTP", "SMTP", "WebSocket", "DNS"],
    correct: 2,
  },
  {
    text: "In binary, what is 1010 + 0110?",
    options: ["10000", "1111", "10010", "1100"],
    correct: 0,
    time: 30,
    explanation: "10 + 6 = 16, which is 10000 in binary.",
  },
  {
    text: "Which company created the TypeScript language?",
    options: ["Google", "Meta", "Microsoft", "Mozilla"],
    correct: 2,
    time: 15,
  },
];

/** Prisma `questions.create` input for the sample questions. */
export function sampleQuestionsCreate() {
  return SAMPLE_QUESTIONS.map((q, order) => ({
    order,
    type: q.type ?? ("MULTIPLE_CHOICE" as const),
    text: q.text,
    timeLimitSec: q.time ?? null,
    explanation: q.explanation ?? "",
    options: {
      create: q.options.map((text, i) => ({ order: i, text, isCorrect: i === q.correct })),
    },
  }));
}
