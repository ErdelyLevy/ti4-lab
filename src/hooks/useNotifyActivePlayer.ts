import { useEffect } from "react";
import {
  playNotificationSound,
  requestNotificationPermission,
  showNotification,
} from "~/utils/notifications";
import { useHydratedDraft } from "./useHydratedDraft";
import { useDraft } from "~/draftStore";
import { appPath } from "~/utils/appPath";

export function useNotifyActivePlayer() {
  const { activePlayer } = useHydratedDraft();
  const activePlayerId = activePlayer?.id;
  const selectedPlayer = useDraft((state) => state.selectedPlayer);

  useEffect(() => {
    requestNotificationPermission();
  }, []);

  const handleNotify = () => {
    const title = "It's your turn to draft!";
    const options = {
      icon: appPath("/icon.png"),
      badge: appPath("/badge.png"),
    };
    showNotification(title, options);
    playNotificationSound();
  };

  useEffect(() => {
    if (activePlayerId === undefined || selectedPlayer === undefined) return;
    if (activePlayerId === selectedPlayer) {
      handleNotify();
    }
  }, [activePlayerId === selectedPlayer]);
}
