"use client";

/**
 * The premium, open-ended voice conversation (ElevenLabs). Loaded only when someone
 * starts one, so the SDK costs everyone else nothing. If it can't connect, the dock
 * goes back to the free on-device guide.
 */
import { useEffect, useMemo, useRef } from "react";
import {
  ConversationProvider,
  useConversationClientTool,
  useConversationControls,
  useConversationInput,
  useConversationMode,
  useConversationStatus,
} from "@elevenlabs/react";
import { CATEGORIES, LOCATIONS, locationById, regionById } from "@/lib/data";
import { longDate } from "@/lib/format";
import { mapStore, useMapStore } from "@/lib/map-store";
import { itemTitle } from "@/lib/set-items.ts";
import { SITE } from "@/lib/site";
import { setItems } from "@/lib/spots";
import type { CategoryId } from "@/lib/types";
import { makeVoiceTools } from "./voice-tools";

export type LiveAuth = { conversationToken: string } | { signedUrl: string } | { agentId: string };

export interface LiveApi {
  send(text: string): void;
  setMuted(muted: boolean): void;
  end(): void;
  /** 0 to 1, for the orb. */
  level(): number;
}
export interface LiveState {
  connected: boolean;
  speaking: boolean;
  muted: boolean;
}
interface Props {
  auth: LiveAuth;
  tier: "free" | "crew";
  onApi: (api: LiveApi | null) => void;
  onState: (s: LiveState) => void;
  onLine: (role: "user" | "agent" | "tool" | "system", text: string) => void;
  onConnected: () => void;
  /** Over: `error` is set when it failed rather than ended. */
  onOver: (error?: string) => void;
}

/** Every pin id by category, so the agent can pass exact ids. The ids say what they are, and sets carry their size. */
const directory = () =>
  (Object.keys(CATEGORIES) as CategoryId[])
    .map((c) => ({ c, ids: LOCATIONS.filter((l) => l.category === c).map((l) => `${l.id}${l.points && l.points.length > 1 ? ` (${l.points.length})` : ""}`) }))
    .filter((x) => x.ids.length)
    .map((x) => `${CATEGORIES[x.c].plural}: ${x.ids.join(", ")}`)
    .join("\n");

export default function LiveSession(props: Props) {
  return (
    <ConversationProvider>
      <Live {...props} />
    </ConversationProvider>
  );
}

function Live({ auth, tier, onApi, onState, onLine, onConnected, onOver }: Props) {
  const selectedId = useMapStore((s) => s.selectedId);
  const selectedItem = useMapStore((s) => s.selectedItem);
  const selectedRegion = useMapStore((s) => s.selectedRegion);
  const { startSession, endSession, sendUserMessage, sendContextualUpdate, getInputVolume, getOutputVolume } = useConversationControls();
  const { status } = useConversationStatus();
  const { isSpeaking } = useConversationMode();
  const { isMuted, setMuted } = useConversationInput();
  const connected = status === "connected";

  const tools = useMemo(() => makeVoiceTools((t) => onLine("tool", t)), [onLine]);
  useConversationClientTool("show_location", tools.show_location);
  useConversationClientTool("search_map", tools.search_map);
  useConversationClientTool("focus_region", tools.focus_region);
  useConversationClientTool("get_latest_news", tools.get_latest_news);
  useConversationClientTool("get_tips", tools.get_tips);
  useConversationClientTool("reset_map", tools.reset_map);
  useConversationClientTool("go_to_place", tools.go_to_place);
  useConversationClientTool("plan_route", tools.plan_route);
  useConversationClientTool("plan_hunt", tools.plan_hunt);
  useConversationClientTool("mark_found", tools.mark_found);
  useConversationClientTool("trophies_and_completion", tools.trophies_and_completion);
  useConversationClientTool("game_facts", tools.game_facts);

  useEffect(() => onState({ connected, speaking: isSpeaking, muted: isMuted }), [connected, isSpeaking, isMuted, onState]);

  useEffect(() => {
    onApi({
      send: sendUserMessage,
      setMuted,
      end: endSession,
      level: () => Math.max(getOutputVolume?.() ?? 0, (getInputVolume?.() ?? 0) * 0.8),
    });
    return () => onApi(null);
  }, [onApi, sendUserMessage, setMuted, endSession, getInputVolume, getOutputVolume]);

  // Keep the agent aware of what the player is looking at.
  useEffect(() => {
    if (!connected) return;
    const loc = locationById(selectedId);
    const region = regionById(selectedRegion);
    const item = loc && selectedItem != null ? setItems.byKey(`${loc.id}/${selectedItem}`) : null;
    if (item) {
      sendContextualUpdate(`The user is now viewing "${itemTitle(item)}" (id ${loc!.id}/${item.i}), one item of the set "${loc!.name}".`);
    } else if (loc) {
      sendContextualUpdate(`The user is now viewing the pin "${loc.name}" (id ${loc.id}, ${CATEGORIES[loc.category].label}, ${loc.confidence}).`);
    } else if (region) sendContextualUpdate(`The user is now viewing the region ${region.name} (id ${region.id}).`);
  }, [connected, selectedId, selectedItem, selectedRegion, sendContextualUpdate]);

  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    let opened = false;
    let over = false;
    const finish = (error?: string) => {
      if (over) return;
      over = true;
      onOver(error);
    };
    const how =
      "conversationToken" in auth
        ? { conversationToken: auth.conversationToken, connectionType: "webrtc" as const }
        : "signedUrl" in auth
          ? { signedUrl: auth.signedUrl, connectionType: "websocket" as const }
          : { agentId: auth.agentId, connectionType: "webrtc" as const };
    startSession({
      ...how,
      onConnect: () => {
        opened = true;
        onConnected();
        const loc = locationById(mapStore.get().selectedId);
        sendContextualUpdate(
          `Context: today is ${longDate(new Date().toISOString())}. The user is on the ${tier === "crew" ? "Crew Pass (paid)" : "free"} tier and is using ${SITE.name}${loc ? `, currently viewing "${loc.name}" (id ${loc.id})` : ""}.`,
        );
        // Today's pins (new ones land daily), so the agent can pass exact ids.
        sendContextualUpdate(
          `Pin directory: every pin id on the map today, by category. A number in brackets means it's a set with that many items. Pass ids to show_location, go_to_place and plan_route.\n${directory()}`,
        );
      },
      onMessage: ({ message, role }) => {
        if (message?.trim()) onLine(role === "agent" ? "agent" : "user", message);
      },
      onDisconnect: () => finish(opened ? undefined : "no connection"),
      onError: (msg: string) => {
        console.warn("[voice]", msg);
        if (!opened || /permission|NotAllowed|denied|NotFound|device/i.test(msg)) finish(msg);
      },
    });
  }, [auth, tier, startSession, sendContextualUpdate, onConnected, onLine, onOver]);

  return null;
}
