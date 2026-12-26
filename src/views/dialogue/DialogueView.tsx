// Dialogue trees (#/<slug>/dialogue/<conversation>): the list on the left, one conversation on the right.

import { useEffect } from 'react';
import { usePref } from '../../lib/prefs.ts';
import { useRoute } from '../../lib/router.ts';
import { useCollection, useBadger } from '../../lib/store.ts';
import { Button, EmptyState, SplitPane, ViewHeader } from '../../ui/index.ts';
import { Conversation } from './Conversation.tsx';
import { ConversationList, NewConversation } from './ConversationList.tsx';
import './DialogueView.css';

export default function DialogueView() {
  const { arg } = useRoute();
  const dialogues = useCollection('dialogues');
  const total = useBadger((s) => s.index.byType.dialogues?.length ?? 0);
  const linked = useBadger((s) => (arg ? s.entities[arg] : undefined));
  const [last, setLast] = usePref<string | null>('dlg.last', null);
  // A link may point at a conversation of another branch: show it all the same.
  const current = (linked?.type === 'dialogues' ? linked : undefined)
    ?? dialogues.find((d) => d.id === last) ?? dialogues.find((d) => d.status !== 'cut') ?? dialogues[0];
  const id = current?.id;
  useEffect(() => { if (id && id !== last) setLast(id); }, [id, last, setLast]);

  if (!current) {
    return (
      <div className="view">
        <ViewHeader title="Dialogue trees" icon="MessagesSquare" hue="teal" />
        <div className="view-body">
          <EmptyState icon="MessagesSquare" hue="teal" title={total ? 'No conversations in this branch' : 'No conversations yet'}
            actions={<NewConversation trigger={(p) => <Button variant="primary" icon="Plus" {...p}>New conversation</Button>} />} />
        </div>
      </div>
    );
  }
  return (
    <div className="view">
      <ViewHeader title="Dialogue trees" icon="MessagesSquare" hue="teal"
        actions={<NewConversation trigger={(p) => <Button variant="primary" icon="Plus" {...p}>New conversation</Button>} />} />
      <div className="dlg-split">
        <SplitPane side="left" prefKey="dlg-list" defaultWidth={20} min={15} max={34} panel={<ConversationList dialogues={dialogues} selected={current.id} />}>
          <Conversation key={current.id} dialogue={current} />
        </SplitPane>
      </div>
    </div>
  );
}
