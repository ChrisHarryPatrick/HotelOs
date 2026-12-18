'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';

export function JacuzziToggle({ roomId, propertyId }: { roomId: string; propertyId: string }) {
  const qc = useQueryClient();
  const room = useQuery({
    queryKey: ['room-jacuzzi', propertyId, roomId],
    queryFn: () => api.get(`/properties/${propertyId}/rooms/${roomId}`).then(r => ({ hasJacuzzi: !!r.data.hasJacuzzi, type: r.data.roomType?.name as string | undefined })),
  });
  const timing = useQuery({
    queryKey: ['room-timing', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/tasks/timing`).then(r => r.data),
  });
  const save = useMutation({
    mutationFn: (hasJacuzzi: boolean) => api.patch(`/properties/${propertyId}/rooms/${roomId}`, { hasJacuzzi }).then(r => r.data),
    onSuccess: (_d, on) => {
      toast.success(on ? 'Marked as a jacuzzi room. New check-out and stayover jobs here get the extra time.' : 'No longer a jacuzzi room.');
      qc.invalidateQueries({ queryKey: ['room-jacuzzi', propertyId, roomId] });
      qc.invalidateQueries({ queryKey: ['shift-capacity'] });
    },
    onError: e => toast.error(errorMessage(e, 'Could not save that.')),
  });
  if (room.isError) return null;
  const extra = timing.data?.settings?.jacuzziCheckout;
  return (
    <label className="flex items-start gap-2.5 text-sm">
      <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300" checked={!!room.data?.hasJacuzzi}
        disabled={room.isLoading || save.isPending} onChange={e => save.mutate(e.target.checked)} />
      <span>
        <span className="font-medium text-slate-800">Jacuzzi / hot tub room</span>
        <span className="block text-xs text-slate-500">
          {typeof extra === 'number' ? `Adds ${extra} min to a check-out clean and a little to stayovers` : 'Adds cleaning time'}. Jobs made from now on use it; jobs already on the board keep their time.
        </span>
      </span>
    </label>
  );
}
