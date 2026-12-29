export const REALTIME_TOPIC = "carbon-small-model:refresh";
export const deviceTopic = (id: string) => `${REALTIME_TOPIC}:device:${id}`;
export const QUEUE_TOPIC = `${REALTIME_TOPIC}:queue`;
export const PRESENCE_TOPIC = "carbon-small-model:presence";
