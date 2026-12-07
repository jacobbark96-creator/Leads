import React, { useState, useEffect, useRef } from 'react';
import { MessageSquare, ArrowRight, Search, Users, User, Shield, ArrowLeft, MessageCircle, Mail } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/authStore';
import { formatDistanceToNow } from 'date-fns';
import { motion, AnimatePresence } from 'framer-motion';
import { InternalChat } from '../../../../components/InternalChat';
import { SmsChatWindow } from '../../../../components/SmsChatWindow';

export const UnifiedMessagesPanel = () => {
  const { profile } = useAuthStore();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState('ALL');
  const [conversations, setConversations] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedChat, setSelectedChat] = useState<any | null>(null);
  const fetchTimeoutRef = useRef<any>(null);
  // Cache of contact number -> resolved display name, so we only resolve new numbers once
  const nameCache = useRef<Record<string, string>>({});

  useEffect(() => {
    if (!profile) return;

    const fetchConversations = async () => {
      // 1. Fetch group chats user is a member of
      const { data: memberships } = await supabase
        .from('internal_group_members')
        .select('group_id')
        .eq('user_id', profile.id);

      const groupIds = memberships?.map(m => m.group_id) || [];

      // 2. Fetch latest messages for each group and direct chat
      const internalQuery = supabase
        .from('internal_messages')
        .select(`
          *,
          sender:sender_id(name),
          receiver:receiver_id(name),
          group:group_id(name)
        `)
        .or(`sender_id.eq.${profile.id},receiver_id.eq.${profile.id},group_id.in.(${groupIds.length > 0 ? groupIds.join(',') : '00000000-0000-0000-0000-000000000000'})`)
        .order('created_at', { ascending: false })
        .limit(100);

      // 3. Fetch SMS/WhatsApp messages
      const isAdmin = profile.role === 'admin' || profile.role === 'super_admin';
      const smsFilter = isAdmin 
        ? `user_id.eq.${profile.id},contact_number.ilike.whatsapp:%`
        : `user_id.eq.${profile.id}`;

      const smsQuery = supabase
        .from('sms_messages')
        .select('*')
        .or(smsFilter)
        .order('created_at', { ascending: false })
        .limit(100);

      const [internalRes, smsRes] = await Promise.all([
        internalQuery, 
        smsQuery
      ]);

      const chatMap = new Map();

      // Process Internal Messages
      if (internalRes.data) {
        internalRes.data.forEach(msg => {
          let chatId, chatName, chatType, isGroup;
          
          if (msg.group_id) {
            chatId = msg.group_id;
            chatName = msg.group?.name || 'Group Chat';
            chatType = 'TEAM';
            isGroup = true;
          } else {
            const otherUser = msg.sender_id === profile.id ? msg.receiver : msg.sender;
            chatId = msg.sender_id === profile.id ? msg.receiver_id : msg.sender_id;
            chatName = otherUser?.name || 'User';
            chatType = 'TEAM';
            isGroup = false;
          }

          if (!chatMap.has(chatId)) {
            chatMap.set(chatId, {
              id: chatId,
              name: chatName,
              type: chatType,
              isGroup: isGroup,
              msg: msg.content,
              time: formatDistanceToNow(new Date(msg.created_at), { addSuffix: true }).replace('about ', ''),
              unread: msg.receiver_id === profile.id && !msg.is_read ? 1 : 0,
              created_at: msg.created_at
            });
          } else if (msg.receiver_id === profile.id && !msg.is_read) {
            chatMap.get(chatId).unread += 1;
          }
        });
      }

      // Process SMS Messages
      if (smsRes.data) {
        smsRes.data.forEach(msg => {
          const chatId = msg.contact_number;
          const isWhatsApp = !!chatId && chatId.toLowerCase().startsWith('whatsapp:');

          // Show the resolved lead/contact name, falling back to the raw number
          const chatName =
            nameCache.current[chatId] ||
            (chatId || '').replace(/^whatsapp:/i, '');

          if (!chatMap.has(chatId)) {
            chatMap.set(chatId, {
              id: chatId,
              name: chatName,
              type: isWhatsApp ? 'WHATSAPP' : 'SMS',
              isGroup: false,
              msg: msg.body || 'Media message',
              time: formatDistanceToNow(new Date(msg.created_at), { addSuffix: true }).replace('about ', ''),
              unread: msg.direction === 'inbound' && !msg.is_read ? 1 : 0,
              created_at: msg.created_at
            });
          } else if (msg.direction === 'inbound' && !msg.is_read) {
            chatMap.get(chatId).unread += 1;
          }
        });
      }

      // Sort combined messages
      const sortedConversations = Array.from(chatMap.values()).sort((a, b) => 
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      
      setConversations(sortedConversations);

      // Resolve any contact numbers we haven't named yet, then patch the list in
      // place. This runs *after* the list is shown so it never blocks rendering,
      // and only unresolved numbers are requested (they're cached once found).
      const uniqueNumbers = Array.from(new Set(
        (smsRes.data || [])
          .map((m: any) => m.contact_number)
          .filter(Boolean)
      )) as string[];
      const missingNumbers = uniqueNumbers.filter(num => !nameCache.current[num]);
      if (missingNumbers.length > 0) {
        try {
          const res = await fetch('/api/contacts/resolve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ numbers: missingNumbers })
          });
          if (res.ok) {
            const json = await res.json();
            const nameMap: Record<string, string> = json?.nameMap || {};
            Object.assign(nameCache.current, nameMap);
            if (Object.keys(nameMap).length > 0) {
              setConversations(prev =>
                prev.map(c => (nameMap[c.id] ? { ...c, name: nameMap[c.id] } : c))
              );
            }
          }
        } catch (err) {
          console.error('Error resolving message names:', err);
        }
      }
    };

    const debouncedFetchConversations = () => {
      if (fetchTimeoutRef.current) clearTimeout(fetchTimeoutRef.current);
      fetchTimeoutRef.current = setTimeout(fetchConversations, 5000); // 5s debounce
    };

    fetchConversations();

    const channelInternal = supabase.channel('internal-messages-panel')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'internal_messages' }, debouncedFetchConversations)
      .subscribe();
      
    const channelSms = supabase.channel('sms-messages-panel')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'sms_messages' }, debouncedFetchConversations)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'sms_messages' }, debouncedFetchConversations)
      .subscribe();

    return () => {
      if (fetchTimeoutRef.current) clearTimeout(fetchTimeoutRef.current);
      supabase.removeChannel(channelInternal);
      supabase.removeChannel(channelSms);
    };
  }, [profile]);

  const filtered = conversations
    .filter(c => activeTab === 'ALL' || c.type === activeTab)
    .filter(c => c.name.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <div className="bg-[#0a0f1c]/60 backdrop-blur-xl border border-white/10 rounded-3xl h-full flex flex-col shadow-[0_8px_32px_0_rgba(0,0,0,0.5)] overflow-hidden relative">
      <AnimatePresence mode="wait">
        {!selectedChat ? (
          <motion.div 
            key="list"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="flex flex-col h-full p-4"
          >
            <div className="flex items-center justify-between mb-3 shrink-0">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-blue-400" />
                <h2 className="text-[11px] font-semibold text-white tracking-wide">MESSAGES & TEAM</h2>
              </div>
              <button 
                onClick={() => setSelectedChat({ id: 'new', name: 'New Message', type: 'new' })}
                className="text-[10px] font-bold bg-blue-600 hover:bg-blue-500 text-white px-2 py-1 rounded-lg transition-colors shadow-sm"
              >
                New
              </button>
            </div>

            <div className="flex items-center gap-1.5 mb-2.5 bg-white/5 p-1 rounded-xl shrink-0">
              {['ALL', 'TEAM', 'SMS', ...(profile?.whatsapp_enabled ? ['WHATSAPP'] : [])].map(tab => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`flex-1 text-[9px] font-bold uppercase tracking-wider py-1 rounded-lg transition-all ${activeTab === tab ? 'bg-white/10 text-white shadow-sm' : 'text-gray-400 hover:text-gray-300'}`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="relative mb-2.5 shrink-0">
              <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none">
                <Search className="h-3.5 w-3.5 text-gray-500" />
              </div>
              <input
                type="text"
                placeholder="Search..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-white/5 border border-white/10 rounded-xl text-xs text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all"
              />
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-1.5 pr-1">
              {activeTab === 'WHATSAPP' && filtered.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center gap-4 p-4">
                  <div className="w-12 h-12 rounded-full bg-[#00a884]/20 flex items-center justify-center">
                    <MessageCircle className="w-6 h-6 text-[#00a884]" />
                  </div>
                  <div className="text-center space-y-2">
                    <h3 className="text-sm font-bold text-white">WhatsApp Business</h3>
                    <p className="text-xs text-gray-400">Connect your WhatsApp Business account to message leads directly from the CRM.</p>
                  </div>
                  <div className="flex flex-col gap-2 w-full mt-2">
                    <button 
                      onClick={() => {
                        const waNumber = prompt('Enter the phone number to WhatsApp (e.g., +447123456789):');
                        if (waNumber) {
                          let formatted = waNumber.replace(/[^\d+]/g, '');
                          if (formatted.startsWith('0')) formatted = '+44' + formatted.substring(1);
                          else if (!formatted.startsWith('+')) formatted = '+' + formatted;
                          
                          setSelectedChat({
                            id: `whatsapp:${formatted}`,
                            name: `whatsapp:${formatted}`,
                            type: 'WHATSAPP'
                          });
                        }
                      }}
                      className="w-full bg-[#00a884] hover:bg-[#00a884]/90 text-white text-xs font-bold py-2 px-4 rounded-xl transition-colors shadow-sm"
                    >
                      Use Openlead WA
                    </button>
                    <button 
                      onClick={() => {
                        import('react-hot-toast').then(mod => {
                          mod.default.success('Facebook Embedded Signup coming soon!');
                        });
                      }}
                      className="w-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold py-2 px-4 rounded-xl transition-colors border border-white/10"
                    >
                      Link your WA
                    </button>
                  </div>
                </div>
              ) : filtered.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center opacity-50">
                  <MessageSquare className="w-6 h-6 text-gray-500 mb-2" />
                  <span className="text-[10px] text-gray-500">No conversations</span>
                </div>
              ) : (
                filtered.map((chat) => (
                  <div 
                    key={chat.id} 
                    onClick={() => setSelectedChat(chat)}
                    className="flex items-center gap-2.5 bg-white/5 hover:bg-white/10 border border-transparent hover:border-white/10 p-2 rounded-2xl transition-all cursor-pointer group"
                  >
                    <div className="relative shrink-0">
                      <div className={`w-8 h-8 rounded-xl bg-gradient-to-br ${
                        chat.type === 'WHATSAPP' 
                          ? 'from-[#00a884] to-[#00d4aa]' 
                          : chat.type === 'SMS'
                            ? 'from-green-600/80 to-green-800/80'
                            : 'from-blue-600/80 to-blue-800/80'
                      } flex items-center justify-center shadow-inner text-white font-bold text-[10px]`}>
                        {chat.name.substring(0, 2).toUpperCase()}
                      </div>
                      {chat.unread > 0 && (
                        <div className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-blue-500 border-2 border-[#0a0f1c] flex items-center justify-center text-[8px] font-black text-white shadow-sm">
                          {chat.unread}
                        </div>
                      )}
                    </div>
                    
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="text-xs font-bold text-white truncate group-hover:text-blue-400 transition-colors">{chat.name}</span>
                        <span className={`text-[9px] font-bold ${chat.unread > 0 ? 'text-blue-400' : 'text-gray-500'}`}>{chat.time}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className={`text-[10px] truncate ${chat.unread > 0 ? 'text-gray-300 font-medium' : 'text-gray-500'}`}>{chat.msg}</span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="mt-2 pt-2 border-t border-white/5 flex items-center justify-center shrink-0">
              <span className="text-[10px] text-gray-500">All messages loaded</span>
            </div>
          </motion.div>
        ) : (
          <motion.div 
            key="chat"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
            className="flex flex-col h-full"
          >
            <div className="absolute top-4 left-4 z-[60]">
              <button 
                onClick={() => setSelectedChat(null)}
                className="p-1.5 bg-white/10 hover:bg-white/20 border border-white/20 rounded-xl text-white transition-all shadow-lg backdrop-blur-md"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 bg-[#0a0f1c]/40">
              {selectedChat.type === 'SMS' || selectedChat.type === 'WHATSAPP' ? (
                <SmsChatWindow
                  contactNumber={selectedChat.id}
                  contactName={selectedChat.name}
                  onClose={() => setSelectedChat(null)}
                />
              ) : (
                <InternalChat 
                  isOpen={true} 
                  isModal={false} 
                  hideSidebar={selectedChat.id !== 'new'}
                  initialActiveChat={selectedChat.id === 'new' ? 'NEW_CHAT' : selectedChat}
                />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
