import { LayoutDashboard, BedDouble, Users, ClipboardList, Building2, Wrench, BarChart3, Settings, CalendarRange, FileUp, CalendarOff, History, MessageSquare } from 'lucide-react';

export const NAV_GROUPS = [
  { title: 'Today', items: [
    { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { label: 'Rooms', href: '/rooms', icon: BedDouble },
    { label: 'Tasks', href: '/tasks', icon: ClipboardList },
    { label: 'Maintenance', href: '/maintenance', icon: Wrench },
    { label: 'Messages', href: '/messages', icon: MessageSquare },
  ] },
  { title: 'Plan', items: [
    { label: 'Weekly Plan', href: '/planner', icon: CalendarRange },
    { label: 'Import Reservations', href: '/import', icon: FileUp },
    { label: 'Employees', href: '/employees', icon: Users },
    { label: 'Time Off', href: '/time-off', icon: CalendarOff },
    { label: 'Public Areas', href: '/areas', icon: Building2 },
  ] },
  { title: 'Records', items: [
    { label: 'Reports', href: '/reports', icon: BarChart3 },
    { label: 'Activity Log', href: '/activity', icon: History },
    { label: 'Settings', href: '/settings', icon: Settings },
  ] },
];
export const NAV_ITEMS = NAV_GROUPS.flatMap(g => g.items);
