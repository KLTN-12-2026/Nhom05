import { randomUUID } from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ChatMessage } from './chatbot';

const key = '@halm_guest_chat_v1';

export async function readGuestChat() {
  const raw = await AsyncStorage.getItem(key);
  if (raw) {
    const state = JSON.parse(raw);
    if (typeof state?.conversationId === 'string' && Array.isArray(state.messages)) {
      return { conversationId: state.conversationId as string, messages: state.messages.slice(-100) as ChatMessage[] };
    }
  }
  const empty = { conversationId: randomUUID(), messages: [] as ChatMessage[] };
  await AsyncStorage.setItem(key, JSON.stringify(empty));
  return empty;
}

export async function appendGuestChat(chat: Awaited<ReturnType<typeof readGuestChat>>, pair: ChatMessage[]) {
  const messages = [...chat.messages, ...pair].slice(-100);
  await AsyncStorage.setItem(key, JSON.stringify({ conversationId: chat.conversationId, messages }));
}

export const forgetGuestChat = () => AsyncStorage.removeItem(key);
