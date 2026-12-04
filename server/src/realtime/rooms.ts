export const sessionRooms = {
  all: (sessionId: string) => `session:${sessionId}:all`,
  admin: (sessionId: string) => `session:${sessionId}:admin`,
  display: (sessionId: string) => `session:${sessionId}:display`,
  participant: (participantId: string) => `participant:${participantId}`,
};
