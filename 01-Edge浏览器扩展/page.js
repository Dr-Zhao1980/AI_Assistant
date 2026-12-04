"use strict";(()=>{var Qt=2e5,St=8e6,en=new Set(["__proto__","constructor","prototype"]),tn=new Set(["network","dom","import","cache"]),G=t=>typeof t=="string"&&t.length>0&&t.length<=512&&!en.has(t)&&!/[\u0000-\u001f]/u.test(t),re=t=>!!t&&typeof t=="object"&&!Array.isArray(t),ce=(t,e=St)=>typeof t=="string"?t.slice(0,e):"",Te=(t,e)=>typeof t=="number"&&Number.isFinite(t)&&t>=0?t:e,$e=(t,e)=>{let n=Te(t,e);return n>0&&n<1e11?n*1e3:n};function xt(t){let e=2166136261,n=2654435769;for(let r=0;r<t.length;r++){let i=t.charCodeAt(r);e=Math.imul(e^i,16777619),n=Math.imul(n^i,2246822507)}return`${(e>>>0).toString(16).padStart(8,"0")}${(n>>>0).toString(16).padStart(8,"0")}:${t.length}`}function nn(t){if(!(typeof t!="string"||t.length>8192))try{let e=new URL(t);if(!["https:","http:"].includes(e.protocol)||e.username||e.password)return;for(let n of[...e.searchParams.keys()])if(/token|secret|auth|signature|credential|^sig$|^key$|^x-amz-|^x-goog-|^sv$|^se$|^sp$/i.test(n))return;return e.href}catch{return}}function vt(t,e){if(!re(t))return null;let n=ce(t.name||t.filename||t.file_name,1024)||`[\u9644\u4EF6 ${e+1}]`,r=nn(t.url||t.download_url||t.image_url);return{id:G(t.id||t.file_id||t.asset_pointer)?t.id||t.file_id||t.asset_pointer:`attachment-${e}`,name:n,kind:ce(t.kind||t.mime_type||t.content_type||"file",100),url:r,available:!!r&&t.available!==!1}}function rn(t,e=!1){let n=e?t.role:t.author?.role;if(!["user","assistant","tool"].includes(n))return!0;let r=t.metadata||{};return!!(t.hidden===!0||r.is_visually_hidden_from_conversation===!0||r.is_hidden===!0||["analysis","reasoning","justify","confidence"].includes(t.channel||r.channel)||["thoughts","reasoning_recap","reasoning","analysis"].includes(t.content?.content_type||t.contentType)||n==="assistant"&&typeof t.recipient=="string"&&!["all","user"].includes(t.recipient)||n==="tool"&&!(r.is_user_visible===!0||r.visibility==="public"||e&&!t.hidden))}function Et(t){let e=t.content,n=ce(typeof e=="string"?t.contentType||"text":e?.content_type||"text",80),r=[],i=[];if(typeof e=="string")r.push(e);else if(re(e))if(Array.isArray(e.parts)){for(let u of e.parts)if(typeof u=="string")r.push(u);else if(re(u)&&(typeof u.text=="string"&&!/reasoning|analysis/i.test(u.content_type||"")&&r.push(u.text),u.asset_pointer||u.content_type==="image_asset_pointer"||u.image_url)){let a=vt(u,i.length);a&&i.push(a)}}else typeof e.text=="string"&&r.push(e.text);let d=t.attachments||t.metadata?.attachments;if(Array.isArray(d))for(let u of d.slice(0,1e3)){let a=vt(u,i.length);a&&!i.some(f=>f.id===a.id)&&i.push(a)}return{content:r.join(`
`).slice(0,St),contentType:n,attachments:i}}function on(t,e,n,r){let i=n.observedAt??Date.now(),d=r?e:re(e.message)?e.message:{},u=rn(d,r),a=u?"structural":r?d.role:d.author?.role,f=u?{content:"",contentType:"structural",attachments:[]}:Et(d),v=r?e.parentId:e.parent,I=r?e.messageId:d.id,_=n.source==="dom"?"dom":r&&tn.has(e.source)?e.source:n.source,A={id:t,messageId:G(I)?I:t,parentId:G(v)&&v!==t?v:null,children:[],role:a,...f,createdAt:$e(r?e.createdAt:d.create_time,i),updatedAt:$e(r?e.updatedAt:d.update_time,i),revision:Math.max(1,Math.floor(Te(e.revision,1))),contentHash:xt(f.content),source:_,confidence:n.source==="dom"?"observed":["network","import"].includes(n.source)||e.confidence==="authoritative"?"authoritative":"unknown",status:u?"unavailable":d.status==="in_progress"||d.status==="streaming"?"streaming":d.status==="temporary"?"temporary":d.status==="unavailable"?"unavailable":"complete",hidden:u,relation:G(v)||v===null&&n.source!=="dom"?"confirmed":"unknown"},b=ce(r?e.channel:d.channel||d.metadata?.channel,80);!u&&b&&(A.channel=b);let R=r?e.replyGroupId:d.metadata?.reply_group_id||d.metadata?.request_id;!u&&G(R)&&(A.replyGroupId=R),r&&!u&&typeof e.reasoning=="string"&&(A.reasoning=ce(e.reasoning,2e6));let l=e.turnId||d.metadata?.turn_id;return G(l)&&(A.turnId=l),r&&(typeof e.bookmark=="boolean"&&(A.bookmark=e.bookmark),typeof e.pinned=="boolean"&&(A.pinned=e.pinned),typeof e.note=="string"&&(A.note=ce(e.note,2e5)),typeof e.label=="string"&&(A.label=ce(e.label,1e3)),Array.isArray(e.tags)&&(A.tags=e.tags.filter(c=>typeof c=="string").slice(0,100).map(c=>c.slice(0,100))),typeof e.annotationsUpdatedAt=="number"&&Number.isFinite(e.annotationsUpdatedAt)&&(A.annotationsUpdatedAt=Math.max(0,e.annotationsUpdatedAt)),e.relation==="unknown"&&(A.relation="unknown")),A}function sn(t,e){let n=new Map;for(let u of Object.keys(t)){let a=e[u]?.message;if(!re(a)||a.author?.role!=="assistant"||a.content?.content_type!=="reasoning_recap"||a.hidden===!0||a.metadata?.is_visually_hidden_from_conversation===!0||a.metadata?.is_hidden===!0||a.recipient&&!["all","user"].includes(a.recipient))continue;let f=Et(a).content.trim();f&&n.set(u,f.slice(0,2e6))}if(!n.size)return;let i=Object.values(t).filter(u=>!u.parentId||!t[u.parentId]).map(u=>({id:u.id,pending:[]})),d=new Set;for(;i.length;){let u=i.pop();if(d.has(u.id))continue;d.add(u.id);let a=t[u.id];if(!a)continue;let f=u.pending;a.role==="user"&&(f=[]);let v=n.get(u.id);v&&!f.includes(v)&&(f=[...f.slice(-63),v]),a.role==="assistant"&&!a.hidden&&f.length&&(a.reasoning=f.join(`

`).slice(0,2e6),a.channel!=="commentary"&&(f=[]));for(let I=a.children.length-1;I>=0;I--)i.push({id:a.children[I],pending:f})}}function an(t){let e=new Set;for(let r of Object.keys(t)){if(e.has(r))continue;let i=new Set,d=[],u=r;for(;u&&t[u]&&!e.has(u);){if(i.has(u)){let a=d[d.length-1];t[a].parentId=null,t[a].relation="unknown";break}i.add(u),d.push(u),u=t[u].parentId}for(let a of d)e.add(a)}let n=new Map(Object.values(t).map(r=>[r.id,r.children]));for(let r of Object.values(t))r.children=[],r.missingParent=!!r.parentId&&!t[r.parentId];for(let r of Object.values(t))r.parentId&&t[r.parentId]&&t[r.parentId].children.push(r.id);for(let r of Object.values(t)){let i=new Set(r.children),d=[];for(let u of n.get(r.id)||[])i.delete(u)&&d.push(u);r.children=[...d,...i]}}function cn(t,e=t.currentNodeId){let n=[],r=new Set,i=e;for(;i&&t.nodes[i]&&!r.has(i);)r.add(i),n.push(i),i=t.nodes[i].parentId;return n.reverse()}function We(t){return!!t&&!t.hidden&&t.role!=="structural"}function Ct(t,e=t.currentNodeId){return cn(t,e).filter(n=>We(t.nodes[n]))}function Le(t,e){if(!G(e.scope))throw new Error("A non-empty account/workspace scope is required");let n=t;if(Array.isArray(n)&&(n=n.find(l=>re(l)&&(l.id===e.conversationId||l.conversation_id===e.conversationId))||(n.length===1?n[0]:null)),!re(n))return null;for(let l=0;l<3&&!n.mapping&&!n.nodes;l++)if(n=n.conversation||n.data||n.result,!re(n))return null;let r=re(n.nodes),i=r?n.nodes:n.mapping;if(!re(i))return null;let d=n.conversation_id||n.id||e.conversationId;if(!G(d)||e.conversationId&&d!==e.conversationId)return null;let u=Object.keys(i);if(u.length>Qt)throw new Error("Conversation exceeds the 200,000 node import limit");let a=Object.create(null),f=0;for(let l of u)if(G(l)&&re(i[l])){let c=on(l,i[l],e,r);if(f+=c.content.length,f>256e6)throw new Error("Conversation exceeds the 256 MB text import limit");a[l]=c}let v=new Map;for(let l of Object.values(a))l.messageId&&v.set(l.messageId,v.has(l.messageId)&&v.get(l.messageId)!==l.id?null:l.id);for(let l of Object.values(a))if(l.parentId&&!a[l.parentId]){let c=v.get(l.parentId);c&&c!==l.id&&(l.parentId=c)}let I=new Map;for(let l of Object.keys(a)){let c=i[l].children;if(Array.isArray(c))for(let s of c){let o=G(s)&&a[s]?s:v.get(s);G(o)&&a[o]&&!a[o].parentId&&o!==l&&!(r?Object.prototype.hasOwnProperty.call(i[o],"parentId"):Object.prototype.hasOwnProperty.call(i[o],"parent"))&&I.set(o,I.has(o)&&I.get(o)!==l?null:l)}}for(let[l,c]of I)c&&(a[l].parentId=c,a[l].relation="confirmed");for(let l of Object.keys(a))Array.isArray(i[l].children)&&(a[l].children=i[l].children.map(c=>G(c)&&a[c]?c:typeof c=="string"?v.get(c):null).filter(c=>G(c)&&!!a[c]&&a[c].parentId===l));an(a),r||sn(a,i);let _=e.observedAt??Date.now(),A=r?n.currentNodeId:n.current_node,b={id:d,scope:e.scope,title:ce(n.title,2048)||"\u672A\u547D\u540D\u5BF9\u8BDD",nodes:a,currentNodeId:G(A)&&a[A]?A:null,activePath:[],updatedAt:r?Te(n.updatedAt,_):$e(n.update_time,_),lastRequestAt:e.requestStartedAt??Te(n.lastRequestAt,_),completeness:n.completeness==="partial"||e.source==="dom"||!A?"partial":"complete",source:e.source,temporary:n.temporary===!0||n.is_temporary===!0};b.activePath=Ct(b),(Object.values(a).some(l=>l.missingParent)||!b.currentNodeId)&&(b.completeness="partial"),(e.source==="dom"||b.completeness==="partial")&&r&&Array.isArray(n.activePath)&&(b.activePath=[...new Set(n.activePath.filter(l=>G(l)&&We(a[l])))]),r&&(G(n.readNodeId)&&a[n.readNodeId]&&(b.readNodeId=n.readNodeId),Array.isArray(n.recentNodeIds)&&(b.recentNodeIds=n.recentNodeIds.filter(l=>G(l)&&a[l]).slice(0,100)));let R=n.links||(n.forked_from_conversation_id?[{conversationId:n.forked_from_conversation_id,nodeId:n.forked_from_node_id,evidence:"explicit forked_from_conversation_id"}]:[]);if(Array.isArray(R)&&(b.links=R.filter(l=>re(l)&&G(l.conversationId)&&l.conversationId!==d).slice(0,100).map(l=>({conversationId:l.conversationId,...G(l.nodeId)?{nodeId:l.nodeId}:{},kind:"cross-conversation",evidence:ce(l.evidence,256)||"explicit imported link"}))),!r)for(let l of Object.keys(a)){let c=i[l]?.message?.metadata?.branching_from_conversation_id;if(G(c)&&c!==d&&!b.links?.some(s=>s.conversationId===c&&s.nodeId===l)&&((b.links||=[]).push({conversationId:c,nodeId:l,kind:"cross-conversation",evidence:"message.metadata.branching_from_conversation_id"}),b.links.length>=100))break}return b}var wt=new WeakMap,kt=new WeakMap;function ln(t){let e=kt.get(t);if(!e){e=new Map;for(let n of Object.values(t))n.parentId&&!t[n.parentId]&&(e.has(n.parentId)||e.set(n.parentId,new Set),e.get(n.parentId).add(n.id));kt.set(t,e)}return e}function dn(t){let e=wt.get(t);if(!e){e=new Map;for(let n of Object.values(t))n.messageId&&e.set(n.messageId,n.id);wt.set(t,e)}return e}function It(t,e,n){let r=new Set,i=n;for(;i&&!r.has(i);){if(i===e)return!0;if(!t[i])break;r.add(i),i=t[i].parentId}return!1}function At(t){return{...t,children:[...t.children],attachments:t.attachments.map(e=>({...e})),...t.tags?{tags:[...t.tags]}:{}}}function un(t,e){return!(e.status==="unavailable"&&e.role!=="structural"&&t.status==="complete"&&e.content.length<t.content.length||e.source==="dom"&&t.confidence==="authoritative"&&t.status==="complete"||e.updatedAt<t.updatedAt&&e.confidence!=="authoritative"||t.confidence==="authoritative"&&e.confidence!=="authoritative"&&e.content.length<t.content.length||e.updatedAt<t.updatedAt&&t.confidence===e.confidence)}function _t(existing, incoming) {
    if (!existing)
        return { conversation: incoming, changedNodeIds: Object.keys(incoming.nodes), revisions: [] };
    if (existing.scope !== incoming.scope || existing.id !== incoming.id)
        throw new Error('Cannot merge conversations across account/workspace or conversation boundaries');
    const nodes = existing.nodes;
    const index = dn(nodes);
    const orphans = ln(nodes);
    const changed = new Set();
    const revisions = [];
    const remap = new Map();
    for (const n of Object.values(incoming.nodes)) {
        const existingId = n.messageId && index.get(n.messageId);
        if (existingId && existingId !== n.id && nodes[existingId] && nodes[existingId].status !== 'temporary' && !existingId.startsWith('temp:'))
            remap.set(n.id, existingId);
    }
    const needsPathRemap = remap.size > 0 || incoming.source === 'dom';
    const mappedPath = needsPathRemap ? incoming.activePath.map(id => remap.get(id) || (nodes[id] ? id : index.get(id)) || id) : incoming.activePath;
    const mappedHead = needsPathRemap && incoming.currentNodeId ? (remap.get(incoming.currentNodeId) || (nodes[incoming.currentNodeId] ? incoming.currentNodeId : index.get(incoming.currentNodeId)) || incoming.currentNodeId) : incoming.currentNodeId;
    if (remap.size) {
        const remapped = Object.create(null);
        for (const n of Object.values(incoming.nodes)) {
            const id = remap.get(n.id) || n.id;
            remapped[id] = { ...n, id, parentId: n.parentId ? remap.get(n.parentId) || n.parentId : null, children: n.children.map(c => remap.get(c) || c) };
        }
        incoming = { ...incoming, nodes: remapped, currentNodeId: mappedHead, activePath: mappedPath };
    }
    else if (mappedHead !== incoming.currentNodeId || mappedPath !== incoming.activePath)
        incoming = { ...incoming, currentNodeId: mappedHead, activePath: mappedPath };
    if (incoming.liveWindowStart || incoming.liveWindowAnchor) {
        const resolve = (id) => id ? remap.get(id) || (nodes[id] ? id : index.get(id)) || id : undefined;
        incoming = { ...incoming, liveWindowStart: resolve(incoming.liveWindowStart), liveWindowAnchor: resolve(incoming.liveWindowAnchor) };
    }
    const stale = incoming.lastRequestAt < existing.lastRequestAt && !(incoming.source === 'network' && existing.source === 'dom');
    let pathDirty = false;
    for (const sourceNode of Object.values(incoming.nodes)) {
        let next = sourceNode;
        const alias = sourceNode.messageId && index.get(sourceNode.messageId);
        if (!nodes[sourceNode.id] && alias && alias !== sourceNode.id && nodes[alias] && (nodes[alias].status === 'temporary' || alias.startsWith('temp:'))) {
            const temp = nodes[alias];
            next = { ...sourceNode, bookmark: temp.bookmark, pinned: temp.pinned, note: temp.note, tags: temp.tags, label: temp.label, annotationsUpdatedAt: temp.annotationsUpdatedAt };
            for (const childId of temp.children)
                if (nodes[childId]?.parentId === alias) {
                    nodes[childId] = { ...nodes[childId], parentId: next.id, missingParent: true };
                    changed.add(childId);
                    if (!orphans.has(next.id))
                        orphans.set(next.id, new Set());
                    orphans.get(next.id).add(childId);
                }
            nodes[alias] = { ...temp, messageId: '', content: '', contentHash: xt(''), attachments: [], hidden: true, role: 'structural', status: 'unavailable', children: [], parentId: null };
            changed.add(alias);
            pathDirty = true;
            if (temp.parentId && nodes[temp.parentId]) {
                const p = nodes[temp.parentId];
                nodes[temp.parentId] = { ...p, children: p.children.filter(id => id !== alias) };
                changed.add(p.id);
            }
        }
        const old = nodes[next.id];
        if (old) {
            const canUse = !stale && un(old, next);
            const contentChanged = canUse && (old.contentHash !== next.contentHash || old.content !== next.content);
            // Viewport observations may add exact turn metadata, but never rewrite an
            // authoritative parent edge or attach arbitrary children to a full tree.
            const topologyAllowed = incoming.source !== 'dom' || existing.completeness !== 'complete' && old.confidence !== 'authoritative';
            const parent = topologyAllowed && (!stale || !old.parentId) && next.relation === 'confirmed' ? next.parentId : old.parentId;
            const safeParent = parent !== old.parentId && It(nodes, next.id, parent) ? old.parentId : parent;
            const newChildren = topologyAllowed ? [...new Set([...old.children, ...next.children])] : old.children;
            const relationChanged = safeParent !== old.parentId;
            const observedTurnChanged = !!next.turnId && !old.turnId && next.role === old.role && (next.messageId === old.messageId || next.id === old.id);
            const metadataChanged = observedTurnChanged || canUse && (old.status !== next.status || old.confidence !== next.confidence || old.role !== next.role || old.source !== next.source || JSON.stringify(old.attachments) !== JSON.stringify(next.attachments) || old.turnId !== next.turnId || old.channel !== next.channel || old.reasoning !== next.reasoning || old.replyGroupId !== next.replyGroupId);
            const annotationsChanged = (next.annotationsUpdatedAt || 0) > (old.annotationsUpdatedAt || 0);
            if (!contentChanged && !relationChanged && !metadataChanged && !annotationsChanged && newChildren.length === old.children.length)
                continue;
            if (contentChanged && old.status === 'complete' && old.content)
                revisions.push({ nodeId: old.id, content: old.content, contentHash: old.contentHash, revision: old.revision, updatedAt: old.updatedAt });
            const annotated = (next.annotationsUpdatedAt || 0) > (old.annotationsUpdatedAt || 0) ? next : old;
            const annotations = { bookmark: annotated.bookmark, pinned: annotated.pinned, note: annotated.note, tags: annotated.tags, label: annotated.label, annotationsUpdatedAt: annotated.annotationsUpdatedAt };
            nodes[next.id] = { ...(canUse ? At(next) : old), ...annotations, turnId: next.turnId && (canUse || observedTurnChanged) ? next.turnId : old.turnId, parentId: safeParent, children: newChildren,
                revision: contentChanged ? old.revision + 1 : old.revision, missingParent: !!safeParent && !nodes[safeParent] };
            changed.add(next.id);
            if (relationChanged)
                pathDirty = true;
            if (relationChanged && old.parentId && nodes[old.parentId]) {
                const p = nodes[old.parentId];
                nodes[p.id] = { ...p, children: p.children.filter(id => id !== old.id) };
                changed.add(p.id);
            }
        }
        else {
            const add = At(next);
            add.children = [];
            // A new ID can close a cycle only when an existing node already refers to it.
            // Normal forward extension therefore needs no ancestor walk per inserted node.
            if ((add.parentId === add.id || orphans.has(add.id)) && It(nodes, next.id, add.parentId)) {
                add.parentId = null;
                add.relation = 'unknown';
            }
            nodes[add.id] = add;
            changed.add(add.id);
        }
        const saved = nodes[next.id];
        if (saved.messageId)
            index.set(saved.messageId, saved.id);
        if (saved.parentId && nodes[saved.parentId] && !nodes[saved.parentId].children.includes(saved.id)) {
            const p = nodes[saved.parentId];
            nodes[p.id] = { ...p, children: [...p.children, saved.id] };
            changed.add(p.id);
            saved.missingParent = false;
        }
        if (saved.parentId && !nodes[saved.parentId]) {
            if (!orphans.has(saved.parentId))
                orphans.set(saved.parentId, new Set());
            orphans.get(saved.parentId).add(saved.id);
            saved.missingParent = true;
        }
        const waiting = orphans.get(saved.id);
        if (waiting) {
            for (const child of waiting)
                if (nodes[child]?.parentId === saved.id) {
                    if (!saved.children.includes(child))
                        saved.children.push(child);
                    nodes[child].missingParent = false;
                    changed.add(child);
                    changed.add(saved.id);
                    pathDirty = true;
                }
            orphans.delete(saved.id);
        }
    }
    // Backfill only incoming children, avoiding a whole-tree scan on every streamed chunk.
    for (const n of Object.values(incoming.nodes))
        if (nodes[n.id])
            for (const child of n.children)
                if (nodes[child]?.parentId === n.id && !nodes[n.id].children.includes(child)) {
                    nodes[n.id].children.push(child);
                    nodes[child].missingParent = false;
                    changed.add(n.id);
                    changed.add(child);
                }
    const authoritativeHead = !stale && incoming.currentNodeId && (incoming.completeness === 'complete' || existing.completeness !== 'complete');
    const sameBranchExtension = !stale && incoming.currentNodeId && incoming.source === 'dom' && incoming.activePath.includes(existing.currentNodeId || '') && incoming.activePath.indexOf(existing.currentNodeId || '') < incoming.activePath.length - 1;
    const newHead = authoritativeHead || sameBranchExtension ? incoming.currentNodeId : existing.currentNodeId;
    const conversation = { ...existing, nodes, currentNodeId: newHead,
        title: !stale && incoming.title !== '未命名对话' ? incoming.title : existing.title,
        updatedAt: Math.max(existing.updatedAt, incoming.updatedAt), lastRequestAt: incoming.source === 'dom' && existing.source !== 'dom' ? existing.lastRequestAt : Math.max(existing.lastRequestAt, incoming.lastRequestAt),
        completeness: existing.completeness === 'complete' || incoming.completeness === 'complete' ? 'complete' : 'partial',
        source: !stale && incoming.source !== 'dom' ? incoming.source : existing.source,
        links: [...(existing.links || [])] };
    for (const link of incoming.links || [])
        if (!conversation.links.some(l => l.conversationId === link.conversationId && l.nodeId === link.nodeId))
            conversation.links.push(link);
    if (sameBranchExtension && !authoritativeHead) {
        const marker = incoming.activePath.indexOf(existing.currentNodeId || '');
        conversation.activePath = [...new Set([...existing.activePath, ...incoming.activePath.slice(marker + 1)])];
    }
    else
        conversation.activePath = pathDirty || newHead !== existing.currentNodeId || authoritativeHead && incoming.source !== 'dom' ? Ct(conversation) : existing.activePath;
    if (incoming.source === 'dom' && existing.completeness === 'complete' && !sameBranchExtension) {
        conversation.activePath = existing.activePath.filter(id => We(nodes[id]));
        conversation.currentNodeId = existing.currentNodeId;
    }
    if (incoming.source === 'dom' && existing.completeness !== 'complete') {
        // Keep previously observed windows. Insert unseen IDs beside the nearest known
        // anchor, retaining old branch nodes without fabricating graph relationships.
        const path = existing.activePath.filter(id => nodes[id] && !nodes[id].hidden);
        const known = new Set(path);
        const window = incoming.activePath.filter(id => nodes[id] && !nodes[id].hidden);
        const shared = window.some(id => known.has(id));
        if (!shared) {
            const add = window.filter(id => !known.has(id));
            if (incoming.observedDirection === 'before')
                path.unshift(...add);
            else
                path.push(...add);
        }
        else {
            let group = [];
            let previous = null;
            for (const id of window) {
                if (known.has(id)) {
                    if (group.length) {
                        const at = previous ? path.indexOf(previous) + 1 : path.indexOf(id);
                        path.splice(Math.max(0, at), 0, ...group);
                        group = [];
                    }
                    previous = id;
                }
                else {
                    group.push(id);
                    known.add(id);
                }
            }
            if (group.length)
                path.splice(previous ? path.indexOf(previous) + 1 : path.length, 0, ...group);
        }
        conversation.activePath = path;
        conversation.currentNodeId = path.at(-1) || null;
    }
    ccnReconcileLivePath112(existing, incoming, conversation, stale);
    if (conversation.activePath.length === existing.activePath.length && conversation.activePath.every((id, i) => id === existing.activePath[i]))
        conversation.activePath = existing.activePath;
    return { conversation, changedNodeIds: [...changed], revisions };
}
/** Reconcile live viewport observations with the last confirmed tree. A DOM
 * observation is not permission to rewrite the server's parent/child graph.
 * The provisional path remains usable for directory/search/navigation/export.
 */
function ccnReconcileLivePath112(existing, incoming, merged, stale) {
    const visible = (id) => We(merged.nodes[id]);
    const old = existing.activePath.filter(visible);
    const oldSet = new Set(old);
    const tail = old.at(-1);
    const window = incoming.activePath.filter(visible);
    const pending = new Set((existing.livePendingIds || []).filter(visible));
    if (stale) {
        merged.activePath = old;
        merged.currentNodeId = existing.currentNodeId;
        return;
    }
    if (incoming.source === 'dom' && existing.completeness === 'complete') {
        // The server head may be a hidden structural record, never in the DOM.
        const anchor = tail ? window.lastIndexOf(tail) : -1;
        // An explicit composer submission can produce a disjoint virtual window.
        // Only its newly observed, stable user identity authorizes that suffix.
        const start = incoming.liveWindowStart ? window.indexOf(incoming.liveWindowStart) : window.findIndex(id => { const parent = incoming.nodes[id]?.parentId; return !oldSet.has(id) && merged.nodes[id]?.role === 'user' && !!parent && (parent === existing.currentNodeId || parent === tail); });
        const detachedUser = start >= 0 && !oldSet.has(window[start]) && merged.nodes[window[start]]?.role === 'user';
        const detachedReply = start >= 0 && !!incoming.liveWindowAnchor && !!tail && (tail === incoming.liveWindowAnchor || (pending.has(tail) && oldSet.has(incoming.liveWindowAnchor) && old.slice(old.indexOf(incoming.liveWindowAnchor) + 1).every(id => pending.has(id) && merged.nodes[id]?.role === 'assistant'))) && merged.nodes[window[start]]?.role === 'assistant';
        const candidates = anchor >= 0 ? window.slice(anchor + 1) : detachedUser || detachedReply ? window.slice(start) : [];
        const suffix = [];
        for (const id of candidates) {
            if (oldSet.has(id))
                break;
            const node = merged.nodes[id];
            // Do not append a known alternative authoritative branch just because it
            // was mounted. The next structured snapshot confirms branch changes.
            if (node.confidence === 'authoritative' && !pending.has(id) && node.relation !== 'unknown') {
                const path = cn(merged, id);
                if (!path.includes(existing.currentNodeId || '') && (!tail || !path.includes(tail)))
                    break;
            }
            suffix.push(id);
        }
        merged.activePath = [...old, ...suffix];
        merged.currentNodeId = suffix.at(-1) || existing.currentNodeId;
        if (suffix.length) {
            for (const id of suffix)
                pending.add(id);
            merged.livePendingAt = incoming.updatedAt;
        }
        merged.livePendingIds = [...pending];
        return;
    }
    if (incoming.source === 'network' && incoming.completeness === 'partial' && existing.completeness === 'complete' && incoming.currentNodeId) {
        // An SSE delta may have only a single message plus a parent reference.
        // Recover the confirmed chain from the merged map, not the sparse delta.
        const chain = cn(merged, incoming.currentNodeId);
        const anchor = tail ? chain.lastIndexOf(tail) : -1;
        const fromHead = existing.currentNodeId ? chain.lastIndexOf(existing.currentNodeId) : -1;
        const at = Math.max(anchor, fromHead);
        if (at >= 0) {
            const suffix = chain.slice(at + 1).filter(id => visible(id) && !oldSet.has(id));
            merged.activePath = [...old, ...suffix];
            merged.currentNodeId = incoming.currentNodeId;
            for (const id of suffix)
                pending.add(id);
            if (suffix.length)
                merged.livePendingAt = incoming.updatedAt;
            merged.livePendingIds = [...pending];
        }
        else {
            merged.activePath = old;
            merged.currentNodeId = existing.currentNodeId;
        }
        return;
    }
    if (incoming.completeness === 'complete' && incoming.livePendingIds?.length && incoming.updatedAt >= existing.updatedAt) {
        // Local persisted envelopes include an observed suffix that may not yet have
        // parent edges. Restore its display path without interpreting it as topology.
        const observed = incoming.activePath.filter(visible);
        const pendingSet = new Set(incoming.livePendingIds);
        const first = observed.findIndex(id => pendingSet.has(id));
        if (first > 0 && observed.slice(0, first).every((id, i) => old[i] === id) && observed.slice(first).every(id => pendingSet.has(id))) {
            merged.activePath = observed;
            merged.currentNodeId = incoming.currentNodeId;
            merged.livePendingIds = observed.slice(first);
            merged.livePendingAt = incoming.livePendingAt;
            return;
        }
    }
    if (incoming.completeness === 'complete' && pending.size) {
        // A GET just after generation may be a shorter same-branch snapshot.
        // Keep only the verified live suffix that is absent from that snapshot.
        // A genuinely different authoritative path always wins.
        const confirmed = merged.activePath;
        const prefix = confirmed.length <= old.length && confirmed.every((id, i) => old[i] === id);
        const suffix = prefix ? old.slice(confirmed.length) : [];
        const preserve = suffix.length > 0 && suffix.every(id => pending.has(id) && (!incoming.nodes[id] || incoming.nodes[id].source === 'dom'));
        if (preserve) {
            merged.activePath = [...confirmed, ...suffix];
            merged.currentNodeId = existing.currentNodeId;
            merged.livePendingIds = suffix;
        }
        else {
            merged.livePendingIds = [];
            merged.livePendingAt = undefined;
        }
    }
}

/** Reconcile live viewport observations with the last confirmed tree. A DOM
 * observation is not permission to rewrite the server's parent/child graph.
 * The provisional path remains usable for directory/search/navigation/export.
 */

var pe="CCN_BRIDGE_V1",Rt="2026.12.03.5";function _e(t=location.href){try{return new URL(t).pathname.match(/(?:^|\/)c\/([a-zA-Z0-9_-]{1,160})(?:\/|$)/)?.[1]||null}catch{return null}}function Me(t=location.href){try{let e=new URL(t);return e.searchParams.get("temporary-chat")==="true"||e.searchParams.get("temporary")==="true"}catch{return!0}}var Oe=0,je="no-scan",fe="native-not-requested";function Tt(){return fe}var Ie=null,ge=t=>!!t&&typeof t=="object";function Je(t){let e=new URL(t.defaultView.location.href);return/\/c\/([^/?#]+)/.exec(e.pathname)?.[1]||e.searchParams.get("conversation_id")||""}function pn(t,e){let n=new Set,r=[t];for(let i=0;r.length&&i<8e3;i++){let d=r.pop();if(n.has(d))continue;n.add(d);let u=d.memoizedProps?.conversationSource;if(ge(u)&&u.contextId===`chatgpt:${e}`&&typeof u.search=="function")return u;d!==t&&d.sibling&&r.push(d.sibling),d.child&&r.push(d.child)}return null}function He(t,e,n){if(!Array.isArray(t)||t.length>2e5)return null;let r=null;for(let i of t){if(!ge(i)||!ge(i.turn))continue;let d=typeof i.turnKey=="string"&&i.turnKey.length>0&&i.turnKey.length<=512?i.turnKey:null,u=Array.isArray(i.turn.messageIds)?i.turn.messageIds.find(f=>typeof f=="string"&&e.has(f)):null,a=typeof u=="string"?u:n==="user"&&d&&/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(d)&&e.has(d)?d:null;if(a){if(r)return null;r={messageId:a,key:d}}}return r}function fn(t){try{let e=Object.getOwnPropertyNames(t).find(n=>n.startsWith("__reactFiber$")||n.startsWith("__reactContainer$"));return e?t[e]:null}catch{return null}}function hn(t){let e=new Set,n=t;for(let f=0;n&&f<256;f++,n=n.return)e.add(n),n.alternate&&e.add(n.alternate);let r=t;for(let f=0;r.return&&f<256;f++)r=r.return;let i=r.stateNode?.current;if(!i)return null;let d=[],u=new Set,a=[i];for(;a.length&&d.length<1e5;){let f=a.pop();u.has(f)||(u.add(f),d.push(f),f.sibling&&a.push(f.sibling),f.child&&a.push(f.child))}return a.length?null:{nodes:d,ancestors:e}}var Lt='[inert],[aria-hidden="true"],[data-ccn-root],[data-app-action-timeline-scroll][role="presentation"]',Nt="[data-turn-key],[data-turn-id-container],[data-turn-id]",Mt="[data-chatgpt-search-message-ids],[data-content-search-message-ids],[data-message-id],[data-message-uuid],[data-dil-source-message-id],[data-dil-message-id]";function Ot(t){return["data-chatgpt-search-message-ids","data-content-search-message-ids","data-message-id","data-message-uuid","data-dil-source-message-id","data-dil-message-id"].flatMap(e=>{let n=t.getAttribute(e)||"";if(n.trim().startsWith("["))try{let r=JSON.parse(n);if(Array.isArray(r))return r.filter(i=>typeof i=="string")}catch{}return n.split(/[\s,]+/).filter(Boolean)})}function De(t,e){if(t.closest(Lt))return!1;let n=t.closest("[data-chatgpt-conversation-selection-target]")?.getAttribute("data-chatgpt-conversation-selection-target");return!n||n===e||!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(n)}function gn(t,e){return Array.from(t.querySelectorAll('[data-app-action-timeline-scroll][role="region"],[data-thread-user-message-navigation-content],[data-thread-find-target="conversation"],[data-chatgpt-conversation-selection-target],main,[role="main"]')).filter(r=>De(r,e)).slice(0,32)}function UeLegacy111(t,e=document,n,r){if(Je(e)!==t)return je="route-mismatch",null;let i=gn(e,t),d=new Set,u=new Set,a=new Set,f=b=>{if(!De(b,t))return;let R=fn(b);R&&d.add(R)};for(let b of i){f(b);let R=Array.from(b.querySelectorAll(Nt+","+Mt+", [data-content-search-unit-key], [data-user-message-bubble], [data-response-body]")).filter(l=>De(l,t));for(let l of R.slice(0,60)){f(l);for(let o of Ot(l))a.add(o);let c=l.closest(Nt),s=c?.getAttribute("data-turn-key")||c?.getAttribute("data-turn-id-container")||c?.getAttribute("data-turn-id");s&&u.add(s);for(let o=l.parentElement,w=0;o&&w<10;w++,o=o.parentElement)f(o)}}if(!d.size)for(let b of Array.from(e.querySelectorAll("body, #root, #__next, [data-reactroot], [data-message-author-role], [data-content-search-unit-key], [data-user-message-bubble]")).slice(0,100))f(b);let v=new Map;for(let b of d){let R=b;for(let o=0;R.return&&o<256;o++)R=R.return;let l=R.stateNode?.current;if(!l)continue;let c=v.get(l);c||(c={seed:b,ancestors:new Set},v.set(l,c));let s=b;for(let o=0;s&&o<256;o++,s=s.return)c.ancestors.add(s),s.alternate&&c.ancestors.add(s.alternate)}let I=[];for(let b of v.values()){let R=hn(b.seed);if(!R)continue;let l=new Set;for(let s of R.nodes){let o=s.memoizedProps?.conversationSource;ge(o)&&o.contextId===`chatgpt:${t}`&&typeof o.search=="function"&&l.add(o)}let c=l.size===1?[...l][0]:null;for(let s of R.nodes){let o=s.memoizedProps;if(!o||!Array.isArray(o.entries)||o.entries.length>2e5||o.conversationId!==void 0&&o.conversationId!==t)continue;let w=o.turnListApi,m=ge(w)&&typeof w.scrollToKey=="function"&&typeof w.getRowElement=="function"?w:null,h=[o.ref?.current,s.ref?.current].find(T=>ge(T)&&typeof T.scrollToMessage=="function"),E=h||null;if(!m&&!E)continue;let k=b.ancestors.has(s),M=pn(s,t)||c,N=0,q=0;for(let T of o.entries){if(!ge(T))continue;let L=T.turnKey;if(typeof L=="string"&&u.has(L)){if(N++,m&&q<4)try{let D=m.getRowElement(L);D&&typeof D.closest=="function"&&D.isConnected&&De(D,t)&&q++}catch{}}else ge(T.turn)&&Array.isArray(T.turn.messageIds)&&T.turn.messageIds.some(D=>typeof D=="string"&&a.has(D))&&N++}if(o.conversationId!==t&&!(k&&(M||N)))continue;let V=n?He(o.entries,n,r):null,Z=(q?1e4:0)+(k?1e3:0)+(N?100:0)+(V?20:0)+(m?10:0)+(o.conversationId===t?1:0);I.push({nav:{api:E,turnList:m,fiber:s,entries:o.entries,source:M},rank:Z})}}let _=I.sort((b,R)=>R.rank-b.rank);if(je=`roots-${i.length}-fibers-${v.size}-apis-${_.length}`,!_.length)return null;let A=_[0];return _.some(b=>b.rank===A.rank&&(b.nav.turnList||b.nav.api)!==(A.nav.turnList||A.nav.api))?(je="ambiguous-active-api",null):A.nav}
/** Compatibility discovery for older/lazy virtual-list layouts. Read only the
 * navigation facade and named layout fields on live committed React owners.
 * No writes to React state, private data stores, or viewport position. */
function discoverCompatibleNative(conversationId, doc, ids, role) {
    const obj = (v) => v !== null && (typeof v === 'object' || typeof v === 'function');
    const read = (v, k) => { try {
        return obj(v) ? v[k] : undefined;
    }
    catch {
        return undefined;
    } };
    const bad = '[inert],[aria-hidden="true"],[data-ccn-root],[data-app-action-timeline-scroll][role="presentation"]';
    const uuid = (s) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
    const live = (e) => { const owner = e.closest('[data-chatgpt-conversation-selection-target]')?.getAttribute('data-chatgpt-conversation-selection-target'); return !e.closest(bad) && (!uuid(owner) || owner === conversationId); };
    const roots = Array.from(doc.querySelectorAll('[data-app-action-timeline-scroll][role="region"],[data-thread-user-message-navigation-content],[data-thread-find-target="conversation"],[data-chatgpt-conversation-selection-target],#thread,main,[role="main"]')).filter(live).slice(0, 16);
    const visibleKeys = new Set(), visibleIds = new Set();
    const anchors = new Set();
    const rowSelector = '[data-turn-key],[data-turn-id-container],[data-turn-id]';
    const identity = '[data-chatgpt-search-message-ids],[data-content-search-message-ids],[data-message-id],[data-message-uuid],[data-dil-source-message-id],[data-dil-message-id]';
    for (const root of roots) {
        anchors.add(root);
        const rows = Array.from(root.querySelectorAll(rowSelector + ',' + identity + ', [data-user-message-bubble], [data-content-search-unit-key], [data-response-body]')).filter(live);
        for (const e of [...rows.slice(0, 32), ...rows.slice(-16)]) {
            anchors.add(e);
            const row = e.closest(rowSelector);
            const key = row?.getAttribute('data-turn-key') || row?.getAttribute('data-turn-id-container') || row?.getAttribute('data-turn-id');
            if (key)
                visibleKeys.add(key);
            for (const name of ['data-chatgpt-search-message-ids', 'data-content-search-message-ids', 'data-message-id', 'data-message-uuid', 'data-dil-source-message-id', 'data-dil-message-id']) {
                const raw = e.getAttribute(name) || '';
                if (raw.length > 8192)
                    continue;
                let values = [];
                try {
                    const j = JSON.parse(raw);
                    if (Array.isArray(j))
                        values = j.filter(x => typeof x === 'string');
                }
                catch { }
                for (const id of values.length ? values : raw.split(/[\s,]+/))
                    if (id)
                        visibleIds.add(id);
            }
        }
    }
    if (!visibleKeys.size && !visibleIds.size)
        return null;
    // Locate committed owners, including the __reactContainer$ FiberRoot shape.
    const committedRoots = new Map();
    for (const e of anchors) {
        for (let a = e, depth = 0; a && depth < 16; a = a.parentElement, depth++) {
            if (!live(a))
                continue;
            let names = [];
            try {
                names = Object.getOwnPropertyNames(a);
            }
            catch { }
            ;
            for (const name of names) {
                if (!name.startsWith('__reactFiber$') && !name.startsWith('__reactContainer$'))
                    continue;
                let seed = read(a, name);
                if (!obj(seed))
                    continue;
                if (obj(read(seed, 'current')))
                    seed = read(seed, 'current');
                let top = seed;
                const path = new Set();
                for (let i = 0; obj(top) && i < 256 && !path.has(top); i++) {
                    path.add(top);
                    const parent = read(top, 'return');
                    if (!obj(parent))
                        break;
                    top = parent;
                }
                const current = read(read(top, 'stateNode'), 'current') || read(top, 'current');
                if (!obj(current))
                    continue;
                let set = committedRoots.get(current);
                if (!set) {
                    set = new Set();
                    committedRoots.set(current, set);
                }
                for (const f of path) {
                    set.add(f);
                    const alt = read(f, 'alternate');
                    if (obj(alt))
                        set.add(alt);
                }
            }
        }
    }
    const candidates = [];
    const fields = ['turnListApi', 'api', 'scrollAdapter', 'virtualizer', 'layout', 'virtualLayout', 'current', 'value', 'state', 'ref', 'conversationSource'];
    const wrappers = (start) => { const queue = [[start, 0]], seen = new Set(), result = []; for (let i = 0; i < queue.length && result.length < 96; i++) {
        const [v, d] = queue[i];
        if (!obj(v) || Array.isArray(v) || seen.has(v) || v instanceof Map || v instanceof Set || read(v, 'nodeType'))
            continue;
        seen.add(v);
        result.push(v);
        if (d < 3)
            for (const k of fields) {
                const next = read(v, k);
                if (obj(next))
                    queue.push([next, d + 1]);
            }
    } return result; };
    const overlaps = (entries) => entries.some(e => visibleKeys.has(read(e, 'turnKey')) || Array.isArray(read(read(e, 'turn'), 'messageIds')) && read(read(e, 'turn'), 'messageIds').some((x) => visibleIds.has(x)));
    const exact = (entries) => !ids || entries.some(e => Array.isArray(read(read(e, 'turn'), 'messageIds')) && read(read(e, 'turn'), 'messageIds').some((x) => ids.has(x)) || role === 'user' && uuid(read(e, 'turnKey')) && ids.has(read(e, 'turnKey')));
    for (const [root, ancestry] of committedRoots) {
        // Walk only the committed tree. Keep the live ancestor path even for large
        // conversations; a very large unrelated subtree cannot starve that path.
        const found = [];
        const stack = [root], seen = new Set();
        const started = performance.now();
        while (stack.length && seen.size < 40000 && performance.now() - started < 45) {
            const f = stack.pop();
            if (!obj(f) || seen.has(f))
                continue;
            seen.add(f);
            found.push(f);
            const child = read(f, 'child'), sibling = read(f, 'sibling');
            if (obj(sibling))
                stack.push(sibling);
            if (obj(child))
                stack.push(child);
        }
        // Confirm alternate owners by the actual committed parent/child chain, even
        // if a long unrelated sibling caused the bounded tree walk to stop.
        const committed = (f) => { let x = f; const chain = new Set(); for (let i = 0; i < 256 && obj(x) && !chain.has(x); i++) {
            if (x === root)
                return true;
            chain.add(x);
            const p = read(x, 'return');
            if (!obj(p))
                return false;
            let ch = read(p, 'child'), n = 0;
            while (obj(ch) && ch !== x && n++ < 2048)
                ch = read(ch, 'sibling');
            if (ch !== x)
                return false;
            x = p;
        } return false; };
        const owners = [...ancestry].filter(f => seen.has(f) || committed(f));
        const scan = [...new Set([...owners, ...found.filter(f => { const p = read(f, "memoizedProps"); return obj(p) && fields.some(k => obj(read(p, k))) || Array.isArray(read(p, "entries")); })])];
        const sources = new Set();
        const layouts = [];
        const sharedEntries = new Set();
        const records = [];
        const scanStarted = performance.now();
        for (const f of scan) {
            if (!ancestry.has(f) && performance.now() - scanStarted > 55)
                break;
            const props = read(f, 'memoizedProps');
            if (!obj(props))
                continue;
            const declared = read(props, 'conversationId');
            if (declared !== undefined && declared !== conversationId)
                continue;
            const onPath = ancestry.has(f);
            const facades = wrappers(props);
            if (onPath)
                facades.push(...wrappers(read(f, "ref")));
            // Only named navigation/layout facades on the mounted owner path; never
            // recursively traverse arbitrary hook values or application stores.
            if (onPath) {
                let hook = read(f, 'memoizedState');
                facades.push(...wrappers(hook));
                const hs = new Set();
                for (let i = 0; obj(hook) && i < 24 && !hs.has(hook); i++) {
                    hs.add(hook);
                    const value = read(hook, 'memoizedState');
                    if (obj(value))
                        facades.push(...wrappers(value));
                    hook = read(hook, 'next');
                }
            }
            for (const v of facades) {
                const es = read(v, "entries");
                if (Array.isArray(es) && es.length <= 200000 && overlaps(es))
                    sharedEntries.add(es);
                if (read(v, 'contextId') === `chatgpt:${conversationId}` && typeof read(v, 'search') === 'function')
                    sources.add(v);
                const map = read(v, 'turnIndexByKey');
                if (map instanceof Map && map.size <= 200000 && [...visibleKeys].some(k => map.has(k)))
                    layouts.push(v);
            }
            if (facades.some(v => typeof read(v, 'scrollToKey') === 'function'))
                records.push({ fiber: f, facades, onPath, route: declared === conversationId });
        }
        const source = sources.size === 1 ? [...sources][0] : null;
        for (const { fiber, facades, onPath, route } of records) {
            if (!onPath && !route)
                continue;
            for (const api of facades) {
                if (typeof read(api, 'scrollToKey') !== 'function')
                    continue;
                const explicit = [...new Set(facades.map(v => read(v, 'entries')).filter((x) => Array.isArray(x) && x.length <= 200000 && overlaps(x)))];
                if (!explicit.length && onPath && sharedEntries.size === 1)
                    explicit.push([...sharedEntries][0]);
                let entries = explicit.find(exact) || explicit[0];
                let evidence = entries ? 2 : 0;
                if (!entries) {
                    const own = facades.filter(v => layouts.includes(v));
                    const maps = [...new Set(own.length ? own : layouts)];
                    if (maps.length !== 1 || !onPath)
                        continue;
                    const map = read(maps[0], 'turnIndexByKey');
                    // The UUID user key must be actually present in the native layout map.
                    // Do not invent an assistant key or use positions as identity evidence.
                    const keys = [...visibleKeys, ...(role === 'user' && ids ? [...ids].filter(uuid) : [])].filter(k => map.has(k));
                    entries = [...new Set(keys)].map(key => ({ turnKey: key, turn: { messageIds: [] } }));
                    evidence = 1;
                }
                if (!entries.length || !overlaps(entries) || (!exact(entries) && !source))
                    continue;
                const list = { scrollToKey: (key, resolve, options) => api.scrollToKey(key, resolve, options), getRowElement: (key) => { if (typeof read(api, 'getRowElement') === 'function')
                        return api.getRowElement(key); const rows = roots.flatMap(r => Array.from(r.querySelectorAll('[data-turn-key]'))).filter(r => live(r) && r.getAttribute('data-turn-key') === key); const unique = [...new Set(rows)]; return unique.length === 1 ? unique[0] : null; } };
                // Keep original facade identity for deduplication; dispatch is still the
                // existing one-shot scrollToKey call and downstream identity verification.
                candidates.push({ api, fiber, entries, source, score: (onPath ? 100 : 0) + (route ? 10 : 0) + evidence + (exact(entries) ? 5 : 0), list });
            }
        }
    }
    const bestByApi = new Map();
    for (const c of candidates) {
        const old = bestByApi.get(c.api);
        if (!old || c.score > old.score)
            bestByApi.set(c.api, c);
    }
    const ranked = [...bestByApi.values()].sort((a, b) => b.score - a.score);
    if (!ranked.length || ranked.length > 1 && ranked[0].score === ranked[1].score)
        return null;
    const best = ranked[0];
    return { api: null, turnList: best.list, fiber: best.fiber, entries: best.entries, source: best.source };
}
// Throttle unsuccessful capability scans during bounded startup/history waits.
const nativeMisses = new WeakMap();
function Ue(conversationId, doc = document, ids, role) {
    const key = conversationId + '|' + (role || '') + '|' + (ids ? [...ids].join(',') : '');
    const miss = nativeMisses.get(doc);
    if (miss?.key === key && performance.now() - miss.at < 220)
        return null;
    let legacy = null;
    try {
        legacy = UeLegacy111(conversationId, doc, ids, role);
    }
    catch {
        je = "no-scan";
    }
    if (legacy) {
        nativeMisses.delete(doc);
        return legacy;
    }
    if (je === 'route-mismatch' || je === 'ambiguous-active-api')
        return null;
    const compatible = discoverCompatibleNative(conversationId, doc, ids, role);
    if (compatible) {
        nativeMisses.delete(doc);
        return compatible;
    }
    nativeMisses.set(doc, { key, at: performance.now() });
    return null;
}

function Pt(t,e,n){let r=Array.from(t.querySelectorAll('[data-app-action-timeline-scroll][role="region"]')).filter(f=>!f.closest('[inert],[aria-hidden="true"]')&&f.getBoundingClientRect().height>0),i=[];for(let f of r)for(let v of Array.from(f.querySelectorAll("[data-turn-key],[data-turn-id-container],[data-message-id]"))){let I=v.closest("[data-chatgpt-conversation-selection-target]")?.getAttribute("data-chatgpt-conversation-selection-target");if(I&&I!==n||v.closest('[inert],[aria-hidden="true"]'))continue;let _=v.getAttribute("data-turn-key")||v.getAttribute("data-turn-id-container")||v.getAttribute("data-message-id");_&&e.has(_)&&v.getBoundingClientRect().height>0&&i.push({row:v,region:f})}if(i.length!==1)return!1;let{row:d,region:u}=i[0],a=d.getBoundingClientRect().top-u.getBoundingClientRect().top-Math.min(72,u.clientHeight*.13);return typeof u.scrollTo=="function"?u.scrollTo({top:u.scrollTop+a,behavior:"instant"}):u.scrollTop+=a,!0}function qt(t,e){return new Promise((n,r)=>{if(e.aborted){r(new DOMException("Cancelled","AbortError"));return}let i=setTimeout(()=>{e.removeEventListener("abort",d),n()},t),d=()=>{clearTimeout(i),e.removeEventListener("abort",d),r(new DOMException("Cancelled","AbortError"))};e.addEventListener("abort",d,{once:!0})})}function Ge(t,e){return new Promise((n,r)=>{let i=()=>r(new DOMException("Cancelled","AbortError"));if(e.aborted){i();return}e.addEventListener("abort",i,{once:!0}),t.then(n,r).finally(()=>e.removeEventListener("abort",i))})}function jt(){Oe++,Ie?.abort(),Ie=null}var he=null,Ke="",Ae=null;function Xe(){Ae&&clearTimeout(Ae),Ae=null,he?.controller.abort(),he=null,Ke=""}function Dt(t,e){let n=e.defaultView.location.href;if(he?.route===n)return he.promise;if(!t.source)return Promise.resolve();he?.controller.abort();let r=new AbortController,i=t.source,d=setTimeout(()=>r.abort(),16e3),u=setInterval(()=>{e.defaultView.location.href!==n&&r.abort()},100),a={route:n,controller:r,promise:Promise.resolve()};return he=a,a.promise=Ge(Promise.resolve().then(()=>{if(r.signal.aborted)throw new DOMException("Cancelled","AbortError");return i.search({query:""},{signal:r.signal})}),r.signal).then(()=>{}).finally(()=>{clearTimeout(d),clearInterval(u),he===a&&(he=null)}),a.promise}function Ze(t,e=document,n){if(t.completeness!=="complete"||t.temporary||Je(e)!==t.id)return;let r=e.defaultView.location.href;if(Ke===r)return;Ke=r;let i=t.activePath.map(a=>t.nodes[a]).find(a=>a?.role==="user");if(!i)return;let d=new Set([i.id,i.messageId].filter(Boolean)),u=a=>{if(e.defaultView.location.href!==r||Ke!==r)return;let f=Ue(t.id,e,d,i.role);if(f&&He(f.entries,d,i.role)){n?.("native-history-ready");return}if(f?.source){Dt(f,e).then(()=>{e.defaultView.location.href===r&&n?.("native-history-prepared")},()=>n?.("native-history-prepare-failed"));return}a<2?Ae=setTimeout(()=>u(a+1),1e3):n?.("native-history-source-missing")};Ae=setTimeout(()=>{Ae=null,u(0)},350)}async function Ut(t,e,n,r=document){if(!e.id||typeof t.id!="string"||t.id.length>256||(t.messageId||"").length>256)return!1;Ie?.abort();let i=new AbortController;Ie=i;let d=++Oe,u=r.defaultView.location.href,a=Date.now();fe="native-started";let f=!1,v=()=>i.abort();n?.addEventListener("abort",v,{once:!0}),n?.aborted&&i.abort();let I=()=>d===Oe&&!i.signal.aborted&&r.defaultView.location.href===u&&Je(r)===e.id,_=setInterval(()=>{(!I()||Date.now()-a>22e3)&&i.abort()},80),A=new Set([t.messageId,t.id].filter(Boolean));try{if(!I())return!1;let b=Ue(e.id,r,A,t.role),R=Date.now()+1800;for(;!b&&I()&&Date.now()<R;)await qt(80,i.signal),b=Ue(e.id,r,A,t.role);if(!I())return!1;if(!b)return f=Pt(r,A,e.id),fe=f?"native-exact-shell":"native-api-unavailable-"+je,f;let l=He(b.entries,A,t.role);if(!l&&b.source){fe="native-history-loading",await Ge(Dt(b,r),i.signal);let c=Date.now()+3e3;for(;I()&&Date.now()<c&&(b=Ue(e.id,r,A,t.role),l=b?He(b.entries,A,t.role):null,!(b&&l));)await qt(80,i.signal)}if(!I())return!1;if(!b||!l)if(b?.api&&!b.turnList&&t.messageId)l={messageId:t.messageId,key:null};else return f=Pt(r,A,e.id),fe=f?"native-exact-shell":`native-target-not-in-entries-${Array.isArray(b?.entries)?b.entries.length:0}-${b?.source?"history":"no-history"}`,f;return b.turnList&&!l.key?(fe="native-key-missing",!1):!b.turnList&&!b.api?!1:(f=!0,fe=b.turnList?"native-key-dispatched":"native-message-dispatched",await Ge(Promise.resolve().then(()=>{if(!I())throw new DOMException("Cancelled","AbortError");if(b.turnList){let c=l.messageId,s=l.key;return b.turnList.scrollToKey(s,o=>!I()||!o?.querySelectorAll?o:[...Array.from(o.querySelectorAll(Mt)),o].find(h=>Ot(h).includes(c)&&!h.closest(Lt))||(t.role==="user"&&o.getAttribute("data-turn-key")===c?o.querySelector('[data-user-message-bubble="true"],[data-content-search-unit-key$=":user"],[data-message-author-role="user"]'):null)||o,{align:"top",signal:i.signal,behavior:"instant"})}return b.api.scrollToMessage(l.messageId)}),i.signal),!0)}catch{return d===Oe&&(fe=f?"native-dispatch-incomplete":"native-request-cancelled-or-failed"),f}finally{clearInterval(_),n?.removeEventListener("abort",v),f||(Ie===i&&(Ie=null),i.abort())}}var Kt=/^[A-Za-z0-9_-]{1,160}$/,oe=(t,e)=>typeof t=="string"&&t.length>0&&t.length<=e&&!/[\u0000-\u001f]/.test(t),te=t=>!!t&&typeof t=="object"&&!Array.isArray(t);function Ht(__target=window){
const ID = /^[A-Za-z0-9_-]{1,160}$/;
const validString = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f]/.test(v);
const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** Observes only same-origin traffic already requested by the page, plus an
 * explicit current-conversation resync. Raw identity fields remain in MAIN;
 * an explicit same-origin resync may use the current signed-in session token for one GET only. No credential is persisted, logged, or bridged.
 * The return value is useful for tests/reversible teardown; normal installation
 * lives for the current document, with capture-off cancelling its own readers. */
function installPageObserver(target = window) {
    const w = target;
    if (w.__CCN_PAGE_OBSERVER_V1__)
        return () => { };
    w.__CCN_PAGE_OBSERVER_V1__ = true;
    let token = '', capture = true, experimental = false, disposed = false;
    let rawUser = '', rawWorkspace = '', userKey = '', workspaceKey = '';
    let userDigest = Promise.resolve(''), workspaceDigest = Promise.resolve('');
    let authValidated = false, authPending = false, authSerial = 0, latestAuth = 0, workspaceVersion = 0, authWorkspaceVersion = 0;
    let identityEpoch = 0, identityRevision = 0, identityTime = 0, routeEpoch = 0, captureEpoch = 0;
    let authTimer;
    let lastIdentity = null;
    let lastConversation = null;
    const pending = new Map();
    const readers = new Set();
    const MAX_BYTES = 32 * 1024 * 1024;
    const emit = (payload) => { if (token && !disposed)
        w.postMessage({ channel: pe, direction: 'page', token, payload }, w.location.origin); };
    const fingerprint = async (s) => {
        try {
            const b = await w.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
            return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
        }
        catch {
            return '';
        } // Missing secure crypto means unknown identity and memory-only capture.
    };
    function cancelOperations(type) {
        for (const [id, p] of pending) {
            if (type && p.type !== type)
                continue;
            p.controller.abort();
            clearTimeout(p.timer);
            pending.delete(id);
        }
        if (!type || type === 'navigate')
            jt();
        if (!type)
            Xe();
    }
    function cancelReaders(all = false) { for (const task of readers)
        if (all || !task.session)
            task.controller.abort(); }
    function identityBoundary() {
        identityEpoch++;
        lastConversation = null;
        cancelOperations();
        cancelReaders();
    }
    function publishIdentity(at = Date.now()) {
        const revision = ++identityRevision, epoch = identityEpoch;
        identityTime = at;
        // Synchronous invalidation precedes hashing: a slow digest can never leave the
        // previous account writable while a new workspace is already being requested.
        lastIdentity = { type: 'identity', userKey, workspaceKey: workspaceKey || 'unconfirmed', observedAt: at, epoch, revision, pending: true, confirmed: false };
        emit(lastIdentity);
        const u = userDigest, a = workspaceDigest, confirmed = authValidated && !authPending && !!rawUser && !!rawWorkspace;
        void Promise.all([u, a]).then(([user, workspace]) => {
            if (disposed || revision !== identityRevision || epoch !== identityEpoch)
                return;
            userKey = user;
            workspaceKey = workspace;
            lastIdentity = { type: 'identity', userKey: user, workspaceKey: workspace || 'unconfirmed', observedAt: at, epoch, revision, pending: authPending, confirmed: confirmed && !!user && !!workspace };
            emit(lastIdentity);
        });
    }
    function observeWorkspace(value, at) {
        if (!value || value === rawWorkspace)
            return;
        if (rawWorkspace)
            identityBoundary();
        rawWorkspace = value;
        workspaceVersion++;
        workspaceKey = '';
        workspaceDigest = fingerprint(value);
        publishIdentity(at);
    }
    function beginAuth(at) {
        const ticket = ++authSerial;
        latestAuth = ticket;
        authWorkspaceVersion = workspaceVersion;
        authPending = true;
        // A routine refresh of the same authenticated session is not a navigation boundary.
        if (authTimer)
            clearTimeout(authTimer);
        authTimer = setTimeout(() => finishAuth(ticket, null, at), 15000);
        publishIdentity(at);
        return ticket;
    }
    function finishAuth(ticket, raw, at) {
        if (ticket !== latestAuth || !authPending || disposed || !capture)
            return;
        if (authTimer)
            clearTimeout(authTimer);
        authTimer = undefined;
        authPending = false;
        const user = record(raw) && record(raw.user) && validString(raw.user.id, 256) ? raw.user.id : '';
        const account = record(raw) && record(raw.account) && validString(raw.account.id, 256) ? raw.account.id : undefined;
        if (!user) {
            if (rawUser || authValidated)
                identityBoundary();
            rawUser = '';
            userKey = '';
            userDigest = Promise.resolve('');
            authValidated = false;
            rawWorkspace = '';
            workspaceVersion++;
            workspaceKey = '';
            workspaceDigest = Promise.resolve('');
            // A failed or signed-out session cannot lend its workspace to the next user.
            publishIdentity(at);
            return;
        }
        const userChanged = !!rawUser && rawUser !== user;
        const workspaceConflict = userChanged && workspaceVersion !== authWorkspaceVersion && !!account && !!rawWorkspace && account !== rawWorkspace;
        if (userChanged) {
            identityBoundary();
            rawWorkspace = '';
            workspaceVersion++;
            workspaceKey = '';
            workspaceDigest = Promise.resolve('');
        }
        if (rawUser !== user) {
            rawUser = user;
            userKey = '';
            userDigest = fingerprint(user);
        }
        authValidated = true;
        // A response that started before a newer workspace header cannot roll it back.
        // On a user switch, a conflicting session account cannot prove which workspace
        // belongs to the new user. Keep it unknown until a later page request supplies
        // its selector; neither side of the conflict is silently chosen or persisted.
        if (!workspaceConflict && account && account !== rawWorkspace && (!rawWorkspace || workspaceVersion === authWorkspaceVersion)) {
            if (rawWorkspace)
                identityBoundary();
            rawWorkspace = account;
            workspaceVersion++;
            workspaceKey = '';
            workspaceDigest = fingerprint(account);
        }
        publishIdentity(at);
    }
    function contextSnapshot() {
        const epoch = identityEpoch, confirmed = authValidated && !authPending && !!rawUser && !!rawWorkspace;
        // These promises and the boolean belong to the request start, not its response.
        const u = userDigest, a = workspaceDigest;
        return Promise.all([u, a]).then(([user, workspace]) => ({ epoch, userKey: user, workspaceKey: workspace || 'unconfirmed', confirmed: confirmed && !!user && !!workspace }));
    }
    function bind() {
        const route = w.location.href;
        return { at: Date.now(), route, routeEpoch, captureEpoch, identityEpoch, context: contextSnapshot(), newChat: !_e(route) && /^\/(?:g\/[^/]+\/?)?$/.test(w.location.pathname) };
    }
    function routeCompatible(binding) {
        if (binding.routeEpoch === routeEpoch && binding.route === w.location.href)
            return true;
        // Creating a new chat legitimately changes / -> /c/id once. Its first envelope
        // must prove that ID before publish() adopts the new route. A->B->A never fits.
        return binding.newChat && routeEpoch === binding.routeEpoch + 1 && !!_e(w.location.href) && Me(binding.route) === Me(w.location.href);
    }
    function current(binding, session = false) {
        return !disposed && capture && binding.captureEpoch === captureEpoch && (session || (binding.identityEpoch === identityEpoch && routeCompatible(binding)));
    }
    function urlOf(input) {
        try {
            const value = typeof input === 'string' ? input : input instanceof w.URL ? input.href : input.url;
            const u = new URL(value, w.location.href);
            return u.origin === w.location.origin ? u : null;
        }
        catch {
            return null;
        }
    }
    function relevant(url) { return !!url && (/^\/backend-api\/(?:f\/)?conversation(?:\/[A-Za-z0-9_-]+)?\/?$/.test(url.pathname) || url.pathname === '/api/auth/session'); }
    async function publish(raw, url, binding, partial = false) {
        if (!current(binding))
            return false;
        const id = url.pathname.match(/\/backend-api\/(?:f\/)?conversation\/([A-Za-z0-9_-]+)\/?$/)?.[1];
        const conv = Le(raw, { scope: 'pending', source: 'network', conversationId: id, observedAt: Date.now(), requestStartedAt: binding.at });
        if (!conv || !ID.test(conv.id))
            return false;
        const routeId = _e(w.location.href);
        if (routeId && conv.id !== routeId)
            return false;
        if (binding.routeEpoch !== routeEpoch) {
            if (!binding.newChat || conv.id !== routeId)
                return false;
            binding.route = w.location.href;
            binding.routeEpoch = routeEpoch;
            binding.newChat = false;
        }
        const context = await binding.context;
        if (!current(binding))
            return false;
        if (partial) {
            conv.completeness = 'partial';
            const mapping = record(raw) && record(raw.mapping) ? raw.mapping : {};
            for (const node of Object.values(conv.nodes)) {
                if (!node.parentId)
                    node.relation = 'unknown';
                const item = mapping[node.id];
                const message = record(item) && record(item.message) ? item.message : null;
                if (node.role === 'assistant' && !node.hidden && node.status === 'complete' && message && message.status !== 'finished_successfully')
                    node.status = 'streaming';
            }
        }
        conv.temporary = Me(binding.route);
        const event = { type: 'conversation', conversation: conv, route: binding.route, routeEpoch: binding.routeEpoch, startedAt: binding.at, context };
        // Only one replay payload; its original identity context remains immutable.
        const previous = lastConversation;
        if (previous && previous.conversation.id === conv.id && previous.route === event.route && previous.routeEpoch === event.routeEpoch && previous.context.epoch === context.epoch && previous.context.confirmed === context.confirmed && previous.context.userKey === context.userKey && previous.context.workspaceKey === context.workspaceKey) {
            // Keep a full graph for replay even when the last observed SSE fragment was
            // partial. Separate request provenance still governs persistence downstream.
            try {
                event.conversation = _t(previous.conversation, conv).conversation;
            }
            catch { /* separate snapshot */ }
        }
        lastConversation = event;
        emit({ ...event, conversation: conv });
        if (experimental && capture && !partial && conv.completeness === 'complete')
            Ze(event.conversation, w.document, code => emit({ type: 'status', code }));
        return true;
    }
    async function readBounded(response, max, signal) {
        const reader = response.body?.getReader();
        if (!reader)
            return '';
        let size = 0;
        const chunks = [];
        const decoder = new TextDecoder();
        const stop = () => { void reader.cancel().catch(() => { }); };
        signal.addEventListener('abort', stop, { once: true });
        try {
            while (!signal.aborted) {
                const r = await reader.read();
                if (r.done)
                    break;
                size += r.value.byteLength;
                if (size > max)
                    throw new Error('response-limit');
                chunks.push(decoder.decode(r.value, { stream: true }));
            }
            if (signal.aborted)
                throw new DOMException('Cancelled', 'AbortError');
            chunks.push(decoder.decode());
            return chunks.join('');
        }
        finally {
            signal.removeEventListener('abort', stop);
            void reader.cancel().catch(() => { });
            reader.releaseLock();
        }
    }
    async function observeStream(response, url, binding, signal) {
        const reader = response.body?.getReader();
        if (!reader)
            return;
        const decoder = new TextDecoder();
        let carry = '', lastEmit = 0, lastId = '', size = 0, last = null;
        const stop = () => { void reader.cancel().catch(() => { }); };
        signal.addEventListener('abort', stop, { once: true });
        async function flush() {
            if (!last || !record(last.message) || !validString(last.message.id, 256) || !validString(last.conversation_id, 160))
                return;
            const message = last.message;
            const parent = record(message.metadata) && typeof message.metadata.parent_id === 'string' ? message.metadata.parent_id : null;
            const raw = { conversation_id: last.conversation_id, current_node: message.id, mapping: { [String(message.id)]: { id: message.id, parent, children: [], message } } };
            await publish(raw, url, binding, true);
        }
        async function line(text) {
            if (!text.startsWith('data:'))
                return;
            const data = text.slice(5).trim();
            if (!data || data === '[DONE]')
                return;
            try {
                const obj = JSON.parse(data);
                if (record(obj) && record(obj.message) && validString(obj.message.id, 256) && validString(obj.conversation_id, 160)) {
                    last = obj;
                    if (Date.now() - lastEmit > 600 || lastId !== obj.message.id) {
                        await flush();
                        lastEmit = Date.now();
                        lastId = obj.message.id;
                    }
                }
            }
            catch { /* Unknown patch dialects fall back to DOM; no guessed parentage. */ }
        }
        try {
            while (!signal.aborted && current(binding)) {
                const r = await reader.read();
                if (r.done)
                    break;
                size += r.value.byteLength;
                if (size > MAX_BYTES)
                    throw new Error('stream-limit');
                carry += decoder.decode(r.value, { stream: true });
                if (carry.length > 2 * 1024 * 1024)
                    throw new Error('stream-line-limit');
                const lines = carry.split('\n');
                carry = lines.pop() || '';
                for (const text of lines)
                    await line(text);
            }
            if (!signal.aborted && current(binding)) {
                carry += decoder.decode();
                if (carry)
                    await line(carry);
                await flush();
            }
        }
        finally {
            signal.removeEventListener('abort', stop);
            void reader.cancel().catch(() => { });
            reader.releaseLock();
        }
    }
    async function observeResponse(response, url, binding, ticket) {
        const session = url.pathname === '/api/auth/session';
        if (!response.ok || !current(binding, session)) {
            if (ticket)
                finishAuth(ticket, null, binding.at);
            return;
        }
        const ct = response.headers.get('content-type') || '', len = Number(response.headers.get('content-length') || 0);
        if (len > MAX_BYTES) {
            emit({ type: 'status', code: 'response-too-large' });
            if (ticket)
                finishAuth(ticket, null, binding.at);
            return;
        }
        if (!/application\/json/i.test(ct) && (!/text\/event-stream/i.test(ct) || session)) {
            if (ticket)
                finishAuth(ticket, null, binding.at);
            return;
        }
        const task = { controller: new AbortController(), binding, session };
        readers.add(task);
        const timer = /text\/event-stream/i.test(ct) ? null : setTimeout(() => task.controller.abort(), session ? 15000 : 30000);
        try {
            const clone = response.clone();
            if (/application\/json/i.test(ct)) {
                const text = await readBounded(clone, MAX_BYTES, task.controller.signal);
                if (!current(binding, session))
                    return;
                const raw = JSON.parse(text);
                if (session) {
                    if (ticket)
                        finishAuth(ticket, raw, binding.at);
                }
                else
                    await publish(raw, url, binding);
            }
            else
                await observeStream(clone, url, binding, task.controller.signal);
        }
        catch {
            if (!task.controller.signal.aborted && current(binding, session))
                emit({ type: 'status', code: session ? 'identity-unavailable' : 'response-format' });
        }
        finally {
            if (timer)
                clearTimeout(timer);
            readers.delete(task);
            if (ticket)
                finishAuth(ticket, null, binding.at);
        }
    }
    const originalFetch = w.fetch;
    const wrappedFetch = function (input, init) {
        const url = urlOf(input);
        let ticket;
        if (capture && url?.pathname.startsWith('/backend-api/')) {
            try {
                const headers = new w.Headers(init?.headers ?? (input instanceof w.Request ? input.headers : undefined));
                const value = headers.get('chatgpt-account-id');
                if (validString(value, 256))
                    observeWorkspace(value, Date.now());
            }
            catch { /* Only the non-secret workspace selector is inspected. */ }
        }
        if (capture && url?.pathname === '/api/auth/session')
            ticket = beginAuth(Date.now());
        const binding = bind();
        const method = String(init?.method || (input instanceof w.Request ? input.method : 'GET')).toUpperCase();
        const live = !!url && capture && method === 'POST' && /^\/backend-api\/(?:f\/)?conversation\/?$/.test(url.pathname);
        if (live)
            emit({ type: 'status', code: 'live-turn-start' });
        const endLive = () => { if (live && current(binding))
            emit({ type: 'status', code: 'live-turn-end' }); };
        let promise;
        try {
            promise = originalFetch.call(w, input, init);
        }
        catch (error) {
            if (ticket)
                finishAuth(ticket, null, binding.at);
            endLive();
            throw error;
        }
        if (capture && relevant(url))
            void promise.then(response => observeResponse(response, url, binding, ticket)).catch(() => { if (ticket)
                finishAuth(ticket, null, binding.at); }).finally(endLive);
        return promise; // Return the page's original promise and Response, untouched.
    };
    w.fetch = wrappedFetch;
    const xhrProto = w.XMLHttpRequest.prototype, originalOpen = xhrProto.open, originalSend = xhrProto.send, originalSetHeader = xhrProto.setRequestHeader;
    const xhrInfo = new WeakMap();
    const wrappedOpen = function (method, url, ...rest) {
        const u = urlOf(String(url));
        if (u)
            xhrInfo.set(this, { url: u });
        else
            xhrInfo.delete(this);
        return originalOpen.call(this, method, url, ...rest);
    };
    const wrappedSetHeader = function (name, value) {
        const result = originalSetHeader.call(this, name, value);
        const info = xhrInfo.get(this);
        if (info && String(name).toLowerCase() === 'chatgpt-account-id' && validString(value, 256))
            info.workspace = value;
        return result;
    };
    const wrappedSend = function (body) {
        const info = xhrInfo.get(this);
        if (info && capture && relevant(info.url)) {
            if (info.url.pathname.startsWith('/backend-api/'))
                observeWorkspace(info.workspace, Date.now());
            if (info.url.pathname === '/api/auth/session')
                info.ticket = beginAuth(Date.now());
            info.binding = bind();
            const onLoad = () => {
                if (xhrInfo.get(this) !== info || !info.binding || !current(info.binding, !!info.ticket))
                    return;
                try {
                    if (this.status < 200 || this.status >= 300)
                        return;
                    const ct = this.getResponseHeader('content-type') || '';
                    if (!/application\/json/i.test(ct))
                        return;
                    const text = this.responseType === '' || this.responseType === 'text' ? this.responseText : null;
                    if (text !== null && text.length > MAX_BYTES)
                        throw new Error('response-limit');
                    const raw = this.responseType === 'json' ? this.response : text !== null ? JSON.parse(text) : null;
                    if (info.ticket)
                        finishAuth(info.ticket, raw, info.binding.at);
                    else if (raw)
                        void publish(raw, info.url, info.binding);
                }
                catch { /* Page XHR completion is never changed by observation. */ }
            };
            const onEnd = () => { this.removeEventListener('load', onLoad); if (info.ticket && info.binding)
                finishAuth(info.ticket, null, info.binding.at); };
            this.addEventListener('load', onLoad, { once: true });
            this.addEventListener('loadend', onEnd, { once: true });
        }
        try {
            return originalSend.call(this, body);
        }
        catch (error) {
            if (info?.ticket && info.binding)
                finishAuth(info.ticket, null, info.binding.at);
            throw error;
        }
    };
    xhrProto.open = wrappedOpen;
    xhrProto.setRequestHeader = wrappedSetHeader;
    xhrProto.send = wrappedSend;
    const routeChanged = () => {
        routeEpoch++;
        lastConversation = null;
        cancelOperations();
        for (const task of readers)
            if (!task.session && !routeCompatible(task.binding))
                task.controller.abort();
        emit({ type: 'route', url: w.location.href, epoch: routeEpoch });
    };
    const originalHistory = { pushState: w.history.pushState, replaceState: w.history.replaceState };
    const historyWrappers = {};
    for (const key of ['pushState', 'replaceState']) {
        const original = originalHistory[key];
        const wrapped = function (...args) { const before = w.location.href; const value = original.apply(this, args); if (w.location.href !== before)
            routeChanged(); return value; };
        historyWrappers[key] = wrapped;
        w.history[key] = wrapped;
    }
    w.addEventListener('popstate', routeChanged);
    const onMessage = (event) => {
        if (disposed || event.source !== w || event.origin !== w.location.origin)
            return;
        const m = event.data;
        if (!record(m) || m.channel !== pe || m.direction !== 'client' || !record(m.payload))
            return;
        const p = m.payload;
        if (p.type === 'hello' && validString(p.token, 100)) {
            if (token && token !== p.token)
                cancelOperations();
            token = p.token;
            emit({ type: 'ready', version: Rt });
            if (lastIdentity)
                emit(lastIdentity);
            if (lastConversation && lastConversation.routeEpoch === routeEpoch && lastConversation.context.epoch === identityEpoch)
                emit(lastConversation);
            return;
        }
        if (m.token !== token || !token)
            return;
        if (p.type === 'configure') {
            if (typeof p.capture !== 'boolean' || typeof p.experimental !== 'boolean')
                return;
            const enabled = p.capture;
            if (capture !== enabled) {
                captureEpoch++;
                lastConversation = null;
                cancelOperations();
                cancelReaders(true);
                if (authTimer)
                    clearTimeout(authTimer);
                authTimer = undefined;
                authPending = false;
                if (!enabled) {
                    authValidated = false;
                }
                else
                    publishIdentity();
            }
            capture = enabled;
            experimental = p.experimental;
            if (!experimental) {
                cancelOperations('navigate');
                Xe();
            }
            else if (capture && lastConversation)
                Ze(lastConversation.conversation, w.document, code => emit({ type: 'status', code }));
            return;
        }
        if (p.type === 'cancel') {
            if (typeof p.requestId !== 'string' || p.requestId.length > 100)
                return;
            if (p.requestId === '') {
                cancelOperations();
                return;
            }
            if (p.requestId === 'navigation') {
                cancelOperations('navigate');
                return;
            }
            const task = pending.get(p.requestId);
            if (task) {
                task.controller.abort();
                clearTimeout(task.timer);
                pending.delete(p.requestId);
            }
            return;
        }
        if ((p.type !== 'resync' && p.type !== 'navigate') || !validString(p.requestId, 100) || typeof p.conversationId !== 'string' || !ID.test(p.conversationId))
            return;
        if (pending.has(p.requestId))
            return;
        const id = _e(w.location.href);
        if (!id || id !== p.conversationId || !capture) {
            emit({ type: 'result', requestId: p.requestId, ok: false, detail: 'route-or-capture' });
            return;
        }
        if (p.type === 'navigate' && (!experimental || !record(p.node) || !validString(p.node.id, 256) || typeof p.node.messageId !== 'string' || p.node.messageId.length > 256 || (p.node.role !== undefined && !['user', 'assistant', 'tool'].includes(String(p.node.role))) || (p.node.turnId !== undefined && (typeof p.node.turnId !== 'string' || p.node.turnId.length > 256)))) {
            emit({ type: 'result', requestId: p.requestId, ok: false, detail: 'navigation-unavailable' });
            return;
        }
        cancelOperations(p.type);
        if (pending.size >= 2) {
            emit({ type: 'result', requestId: p.requestId, ok: false, detail: 'busy' });
            return;
        }
        const requestId = p.requestId, controller = new AbortController();
        let binding = bind();
        const timer = setTimeout(() => controller.abort(), p.type === 'navigate' ? 23500 : 11000);
        pending.set(requestId, { controller, type: p.type, timer });
        const task = async () => {
            if (p.type === 'resync') {
                // Use the current authorized session only, in MAIN. Credentials never cross
                // the page bridge or enter storage. No alternate account, origin, or route.
                const initialRoute = w.location.href, initialEpoch = routeEpoch;
                const url = new URL('/backend-api/conversation/' + encodeURIComponent(id), w.location.origin);
                const headers = { Accept: 'application/json' };
                let sessionVerified = false;
                try {
                    const sessionResponse = await originalFetch.call(w, new URL('/api/auth/session', w.location.origin).href, { credentials: 'same-origin', redirect: 'error', signal: controller.signal });
                    if (sessionResponse.ok && w.location.href === initialRoute && routeEpoch === initialEpoch && !controller.signal.aborted) {
                        const session = JSON.parse(await readBounded(sessionResponse, 512 * 1024, controller.signal));
                        if (record(session) && record(session.user) && validString(session.user.id, 256)) {
                            const ticket = beginAuth(Date.now());
                            finishAuth(ticket, session, Date.now());
                            sessionVerified = true;
                            if (typeof session.accessToken === 'string' && session.accessToken.length < 16384 && session.accessToken.length > 0)
                                headers.Authorization = 'Bearer ' + session.accessToken;
                        }
                    }
                }
                catch { /* Keep DOM-only mode when session confirmation fails. */ }
                if (controller.signal.aborted || w.location.href !== initialRoute || routeEpoch !== initialEpoch || !capture)
                    return false;
                if (!sessionVerified) {
                    emit({ type: 'status', code: 'auto-session-unavailable' });
                    return false;
                }
                binding = bind();
                if (rawWorkspace)
                    headers['chatgpt-account-id'] = rawWorkspace;
                const response = await originalFetch.call(w, url.href, { credentials: 'same-origin', redirect: 'error', headers, signal: controller.signal });
                delete headers.Authorization;
                if (!response.ok || !current(binding) || controller.signal.aborted)
                    return false;
                const text = await readBounded(response, MAX_BYTES, controller.signal);
                if (!current(binding) || controller.signal.aborted)
                    return false;
                return await publish(JSON.parse(text), url, binding);
            }
            const input = p.node;
            const node = { id: input.id, messageId: input.messageId, turnId: input.turnId, role: input.role };
            return await Ut(node, { id }, controller.signal, w.document);
        };
        void task().then(ok => { if (!disposed)
            emit({ type: 'result', requestId, ok: !!ok && !controller.signal.aborted && current(binding), ...(p.type === 'navigate' ? { detail: Tt() } : {}) }); })
            .catch(() => { if (!disposed)
            emit({ type: 'result', requestId, ok: false, detail: 'unavailable' }); })
            .finally(() => { clearTimeout(timer); if (pending.get(requestId)?.controller === controller)
            pending.delete(requestId); });
    };
    w.addEventListener('message', onMessage);
    return () => {
        if (disposed)
            return;
        disposed = true;
        capture = false;
        captureEpoch++;
        cancelOperations();
        cancelReaders(true);
        if (authTimer)
            clearTimeout(authTimer);
        w.removeEventListener('message', onMessage);
        w.removeEventListener('popstate', routeChanged);
        if (w.fetch === wrappedFetch)
            w.fetch = originalFetch;
        if (xhrProto.open === wrappedOpen)
            xhrProto.open = originalOpen;
        if (xhrProto.send === wrappedSend)
            xhrProto.send = originalSend;
        if (xhrProto.setRequestHeader === wrappedSetHeader)
            xhrProto.setRequestHeader = originalSetHeader;
        for (const key of ['pushState', 'replaceState'])
            if (w.history[key] === historyWrappers[key])
                w.history[key] = originalHistory[key];
        lastConversation = null;
        lastIdentity = null;
        delete w.__CCN_PAGE_OBSERVER_V1__;
    };
}

return installPageObserver(__target);
}var ze="CCN_SCAN_V110";var se=Object.freeze({responseBytes:33554432,conversationBytes:67108864,conversationNodes:1e5,conversations:1e5,listPages:2e3,mappingPages:1e3,requestTimeoutMs:45e3,ackTimeoutMs:12e4}),O=t=>!!t&&typeof t=="object"&&!Array.isArray(t),be=t=>typeof t=="string"&&/^[A-Za-z0-9_-]{1,160}$/.test(t),ve=t=>typeof t=="string"&&/^[A-Za-z0-9_-]{16,100}$/.test(t),le=t=>Number.isSafeInteger(t)&&Number(t)>=0,zt=t=>typeof t=="string"&&/^[a-f0-9]{64}$/.test(t);function Re(t){if(!O(t)||!zt(t.userKey)||!zt(t.workspaceKey)||!le(t.identityEpoch)||!le(t.routeEpoch)||typeof t.route!="string"||t.route.length>4096)return!1;try{let e=new URL(t.route);if(!["https://chatgpt.com","https://chat.openai.com"].includes(e.origin))return!1}catch{return!1}return(t.includeArchived===void 0||typeof t.includeArchived=="boolean")&&(t.includeProjects===void 0||typeof t.includeProjects=="boolean")}function Se(t="session"){return{phase:t,discovered:0,completed:0,succeeded:0,failed:0,skipped:0,pages:0,bytes:0,retryInMs:0,warnings:[]}}var x=class extends Error{constructor(n,r=0){super(n);this.code=n;this.status=r;this.name="ScanError"}code;status};function Ye(){return new DOMException("\u626B\u63CF\u5DF2\u53D6\u6D88","AbortError")}function ee(t){if(t.aborted)throw Ye()}function we(t){return t instanceof x?t.code:t instanceof Error&&t.name==="AbortError"?"cancelled":"scan-unavailable"}var yn=t=>typeof t=="string"&&t.length>0&&t.length<=4096?t:Number.isSafeInteger(t)&&Number(t)>=0?Number(t):null,Ft=t=>yn(t.next_cursor??t.cursor);function bn(t,e,n){let r=new URLSearchParams;return t==="projects"?(r.set("conversations_per_gizmo","0"),n!==null&&r.set("cursor",String(n)),"/backend-api/gizmos/snorlax/sidebar?"+r):(r.set("limit",typeof t=="object"?"50":"100"),typeof t=="object"?(r.set("cursor",String(n??0)),"/backend-api/gizmos/"+encodeURIComponent(t.project)+"/conversations?"+r):(r.set("offset",String(e)),r.set("is_archived",String(t==="archived")),r.set("order","updated"),n!==null&&r.set("cursor",String(n)),"/backend-api/conversations?"+r))}function vn(t){if(O(t)&&O(t.mapping))return t;if(O(t)&&O(t.conversation)&&O(t.conversation.mapping))return t.conversation;throw new x("conversation-format")}async function Bt(t,e,n){if(!be(e))throw new x("conversation-id");let r=null,i=null,d=0,u=new Set;for(let a=0;a<se.mappingPages;a++){t.check(),ee(n);let f="/backend-api/conversation/"+encodeURIComponent(e)+(i===null?"":"?"+new URLSearchParams({cursor:String(i)})),v=await t.get(f,n);t.check(),ee(n);let I=vn(v),_=I.conversation_id??I.id;if(_!==void 0&&_!==e)throw new x("conversation-id-mismatch");if(d+=JSON.stringify(I).length*2,d>se.conversationBytes)throw new x("conversation-size-limit");if(!r)r={...I,conversation_id:e,mapping:{...I.mapping}};else{let R=r.mapping;for(let[l,c]of Object.entries(I.mapping)){let s=R[l];if(O(s)&&O(c)){if(s.parent!=null&&c.parent!=null&&s.parent!==c.parent)throw new x("mapping-parent-conflict");R[l]={...s,...c,children:[...new Set([...Array.isArray(s.children)?s.children:[],...Array.isArray(c.children)?c.children:[]])]}}else R[l]=c}}if(Object.keys(r.mapping).length>se.conversationNodes)throw new x("conversation-node-limit");let A=Ft(I);if(A===null){if(I.has_more===!0||I.has_more_nodes===!0||I.is_partial===!0)throw new x("mapping-incomplete");let R=Le(r,{scope:"pending",source:"network",conversationId:e,observedAt:Date.now(),requestStartedAt:Date.now()});if(!R||!Object.keys(R.nodes).length)throw new x("conversation-empty");if(Object.values(R.nodes).some(c=>c.missingParent))throw new x("mapping-incomplete");let l=new Set(Object.keys(R.nodes));for(let c of Object.values(R.nodes))c.messageId&&l.add(c.messageId);for(let c of Object.values(r.mapping))if(O(c)&&Array.isArray(c.children)&&c.children.some(s=>typeof s=="string"&&!l.has(s)))throw new x("mapping-incomplete");return R.completeness="complete",R}let b=String(A);if(u.has(b)||String(i)===b)throw new x("mapping-cursor-loop");u.add(b),i=A}throw new x("mapping-page-limit")}async function Qe(t,e){let{signal:n}=e,r=Se("listing"),i=new Set,d=new Set,u=new Set,a=Math.min(se.conversations,Math.max(1,e.maxConversations??se.conversations)),f=0,v=()=>e.onProgress?.({...r,warnings:[...r.warnings]}),I=l=>{!r.warnings.includes(l)&&r.warnings.length<40&&r.warnings.push(l)},_=()=>{ee(n),t.check()},A=l=>{if(!(!O(l)||!be(l.id))){if(l.is_temporary_chat===!0){u.has(l.id)||(u.add(l.id),r.skipped++);return}i.size<a?i.add(l.id):i.has(l.id)||I("conversation-limit"),r.discovered=i.size}};async function b(l){let c=0,s=null,o=new Set,w=new Set,m=typeof l=="object"||l==="projects";for(let h=0;h<se.listPages;h++){_();let E=await t.get(bn(l,c,s),n);if(_(),!O(E)||!Array.isArray(E.items)||E.items.length>1e4)throw new x("list-format");r.pages++,E.has_missing_conversations===!0&&I("server-reports-missing-conversations");let k=[];for(let q of E.items)if(l==="projects"){if(!O(q))continue;let V=O(q.gizmo)&&O(q.gizmo.gizmo)?q.gizmo.gizmo:O(q.gizmo)?q.gizmo:q;be(V.id)&&(d.add(V.id),k.push(V.id)),O(q.conversations)&&Array.isArray(q.conversations.items)&&q.conversations.items.forEach(A)}else A(q),O(q)&&be(q.id)&&k.push(q.id);if(v(),!E.items.length)return;let M=k.join("|");if(M&&w.has(M))throw new x("list-repeated-page");M&&w.add(M);let N=Ft(E);if(N!==null){let q=String(N);if(o.has(q)||s!==null&&String(s)===q)throw new x("list-cursor-loop");o.add(q),s=N}else{if(m||E.has_more===!1||E.total!=null&&c+E.items.length>=Number(E.total)||E.total==null&&E.has_more!==!0&&E.items.length<100)return;c+=E.items.length,s=null}if(i.size>=a&&l!=="projects"){I("conversation-limit");return}}throw new x("list-page-limit")}async function R(l){try{await b(l)}catch(c){_();let s=we(c);if(["session-unavailable","identity-changed","workspace-changed","route-changed","unauthorized"].includes(s))throw c;f++,I((l==="main"?"history":l==="archived"?"archive":l==="projects"?"projects":"project-history")+"-"+s),v()}}try{if(v(),await R("main"),e.includeArchived!==!1&&await R("archived"),e.includeProjects!==!1){r.phase="projects",v(),await R("projects");for(let c of d)_(),await R({project:c})}r.phase="fetching",v();for(let c of i){_();let s;try{s=await Bt(t,c,n)}catch(o){_();let w=we(o);if(["session-unavailable","identity-changed","workspace-changed","route-changed","unauthorized"].includes(w))throw o;r.failed++,r.completed++,I(w),v();continue}_();try{await e.onConversation(s)}catch{throw new x("consumer-failed")}_(),r.succeeded++,r.completed++,r.bytes+=Object.values(s.nodes).reduce((o,w)=>o+w.content.length*2,0),v()}r.phase="complete",v();let l=!i.size&&f>0;return{...r,warnings:[...r.warnings],status:l?"unavailable":r.failed||f||r.warnings.length?"partial":"complete",code:l?"structured-api-unavailable":"finished"}}catch(l){let c=we(l),s=n.aborted||["cancelled","route-changed","identity-changed","workspace-changed"].includes(c);return r.phase=s?"cancelled":"error",v(),{...r,warnings:[...r.warnings],status:s?"cancelled":r.succeeded?"partial":"unavailable",code:c}}}var Fe=t=>typeof t=="string"&&t.length>0&&t.length<=256&&!/[\u0000-\u0020\u007f]/.test(t),wn=t=>{let e;try{e=new URL(t,"https://chatgpt.com")}catch{return!1}if(!t.startsWith("/")||t.startsWith("//")||e.origin!=="https://chatgpt.com"||e.hash)return!1;if(e.pathname==="/api/auth/session")return!e.search;let n=[...e.searchParams.keys()];return e.pathname==="/backend-api/conversations"?n.every(r=>["offset","limit","is_archived","order","cursor"].includes(r)):e.pathname==="/backend-api/gizmos/snorlax/sidebar"?n.every(r=>["conversations_per_gizmo","cursor"].includes(r)):/^\/backend-api\/gizmos\/[A-Za-z0-9_-]{1,160}\/conversations$/.test(e.pathname)?n.every(r=>["limit","cursor"].includes(r)):/^\/backend-api\/conversation\/[A-Za-z0-9_-]{1,160}$/.test(e.pathname)&&n.every(r=>r==="cursor")};async function Ne(t,e,n=se.responseBytes){if(ee(e),Number(t.headers.get("content-length"))>n)throw new x("response-size-limit");if(!/application\/json(?:\s*;|$)/i.test(t.headers.get("content-type")||""))throw new x("response-content-type");let r=t.body?.getReader();if(!r)throw new x("response-empty");let i=new TextDecoder("utf-8",{fatal:!0}),d=[],u=0,a=()=>{r.cancel().catch(()=>{})};e.addEventListener("abort",a,{once:!0});try{for(;;){ee(e);let{done:f,value:v}=await r.read();if(f)break;if(u+=v.byteLength,u>n)throw new x("response-size-limit");d.push(i.decode(v,{stream:!0}))}return ee(e),d.push(i.decode()),JSON.parse(d.join(""))}finally{e.removeEventListener("abort",a),r.cancel().catch(()=>{}),r.releaseLock()}}function et(t,e,n=Date.now()){let r=t?.trim()?Number(t):NaN,i=t?Date.parse(t):NaN,d=Number.isFinite(r)&&r>=0?r*1e3:Number.isFinite(i)?Math.max(0,i-n):NaN;return Math.min(6e4,Math.max(250,Number.isFinite(d)?d:1500*2**e))}function tt(t,e){return ee(e),new Promise((n,r)=>{let i=()=>{clearTimeout(d),e.removeEventListener("abort",i),r(Ye())},d=setTimeout(()=>{e.removeEventListener("abort",i),n()},t);e.addEventListener("abort",i,{once:!0}),e.aborted&&i()})}function nt(t=window){let e=t;if(e.__CCN_SCAN_V110__)return()=>{};if(!["https://chatgpt.com","https://chat.openai.com"].includes(e.location.origin))return()=>{};e.__CCN_SCAN_V110__=!0;let n=e.fetch,r=!1,i="",d="",u=null,a=null,f=null,v=s=>{!r&&i&&e.postMessage({channel:ze,direction:"page",version:1,token:i,payload:s},e.location.origin)},I=s=>{u&&(u.reason=s,u.controller.abort(),u.ack?.finish(!1))},_=async s=>Array.from(new Uint8Array(await e.crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))).map(o=>o.toString(16).padStart(2,"0")).join(""),A=s=>{try{return new URL(typeof s=="string"?s:s instanceof e.URL?s.href:s.url,e.location.href)}catch{return null}},b=function(s,o){let w=A(s);if(w?.origin===e.location.origin&&w.pathname.startsWith("/backend-api/"))try{let E=new e.Headers(o?.headers??(s instanceof e.Request?s.headers:void 0)).get("chatgpt-account-id");Fe(E)&&(d&&d!==E&&I("workspace-changed"),d=E)}catch{}let m=n.call(e,s,o);if(u&&w?.origin===e.location.origin&&w.pathname==="/api/auth/session"){let h=u;m.then(async E=>{if(u!==h||h.controller.signal.aborted||!E.ok)return;let k=await Ne(E.clone(),h.controller.signal,512*1024);(!O(k)||!O(k.user)||!Fe(k.user.id)||await _(k.user.id)!==h.context.userKey)&&I("identity-changed")}).catch(()=>{})}return m};e.fetch=b;async function R(s){let o=Se(),w="",m="",h="",E=0,k=s.controller.signal,M=L=>{o=L,v({type:"progress",requestId:s.requestId,context:s.context,progress:L})},N=()=>{if(r||u!==s)throw new x("cancelled");if(k.aborted)throw new x(s.reason||"cancelled");if(e.location.href!==s.context.route||a!==null&&a!==s.context.routeEpoch)throw new x("route-changed");if(f!==null&&f!==s.context.identityEpoch)throw new x("identity-changed");if(h&&d&&h!==d)throw new x("workspace-changed")};async function q(L,D=!1){if(!wn(L))throw new x("endpoint-rejected");for(let $=0;$<4;$++){N();let z=new AbortController,F=()=>z.abort();k.addEventListener("abort",F,{once:!0});let W=setTimeout(F,se.requestTimeoutMs),B={Accept:"application/json"};D||(w&&(B.Authorization="Bearer "+w),h&&(B["chatgpt-account-id"]=h));let U;try{if(U=await n.call(e,new URL(L,e.location.origin).href,{method:"GET",credentials:"same-origin",redirect:"error",headers:B,signal:z.signal,cache:"no-store"}),N(),U.status===401||U.status===403)throw new x("unauthorized",U.status);if((U.status===429||U.status===503)&&$<3){let ye=et(U.headers.get("retry-after"),$);U.body?.cancel().catch(()=>{}),clearTimeout(W),k.removeEventListener("abort",F),delete B.Authorization,M({...o,phase:"backoff",retryInMs:ye}),await tt(ye,k),N();continue}if(!U.ok)throw new x(U.status===429?"rate-limit":"http-"+U.status,U.status);let me=await Ne(U,z.signal,D?512*1024:se.responseBytes);return N(),me}catch(me){throw N(),z.signal.aborted?new x("request-timeout"):me}finally{delete B.Authorization,clearTimeout(W),k.removeEventListener("abort",F)}}throw new x("rate-limit")}async function V(){let L=await q("/api/auth/session",!0);if(N(),!O(L)||!O(L.user)||!Fe(L.user.id))throw new x("session-unavailable");let D=L.user.id,$=O(L.account)&&Fe(L.account.id)?L.account.id:"",z=d||$;if(!z)throw new x("workspace-unconfirmed");let[F,W]=await Promise.all([_(D),_(z)]);if(N(),F!==s.context.userKey)throw new x("identity-changed");if(W!==s.context.workspaceKey)throw new x("workspace-changed");m=D,h=z,w=typeof L.accessToken=="string"&&L.accessToken.length>0&&L.accessToken.length<=16384?L.accessToken:"",E=Date.now()}let Z=setInterval(()=>{try{N()}catch(L){I(we(L))}},200),T;try{M(o),await V(),T=await Qe({check:N,get:async L=>(N(),Date.now()-E>3e4&&await V(),q(L))},{signal:k,includeArchived:s.context.includeArchived,includeProjects:s.context.includeProjects,onProgress:M,onConversation:async L=>{N();let D=++s.sequence,$=new Promise((z,F)=>{let W=me=>{clearTimeout(U),k.removeEventListener("abort",B),s.ack=void 0,me?z():F(new x("consumer-failed"))},B=()=>W(!1),U=setTimeout(()=>W(!1),se.ackTimeoutMs);s.ack={sequence:D,finish:W},k.addEventListener("abort",B,{once:!0})});v({type:"conversation",requestId:s.requestId,context:s.context,sequence:D,conversation:L}),await $,N()}}),s.reason&&(T={...T,status:"cancelled",phase:"cancelled",code:s.reason})}catch(L){let D=s.reason||we(L),$=k.aborted||["route-changed","workspace-changed","identity-changed","cancelled"].includes(D);T={...o,phase:$?"cancelled":"error",status:$?"cancelled":"unavailable",code:D}}finally{clearInterval(Z),w="",m="",h="",s.ack?.finish(!1)}u===s&&(v({type:"done",requestId:s.requestId,context:s.context,summary:T}),u=null)}let l=s=>{if(r||s.source!==e||s.origin!==e.location.origin||!O(s.data))return;let o=s.data;if(o.channel===pe&&o.direction==="page"&&O(o.payload)){let m=o.payload;m.type==="route"&&le(m.epoch)&&(a=m.epoch,u&&m.epoch!==u.context.routeEpoch&&I("route-changed")),m.type==="identity"&&le(m.epoch)&&(f=m.epoch,u&&(m.epoch!==u.context.identityEpoch||m.confirmed===!0&&(m.userKey!==u.context.userKey||m.workspaceKey!==u.context.workspaceKey))&&I("identity-changed"));return}if(o.channel!==ze||o.direction!=="client"||o.version!==1||!ve(o.token)||!O(o.payload))return;let w=o.payload;if(w.type==="hello"){i&&i!==o.token&&I("client-replaced"),i=o.token,v({type:"ready",version:1});return}if(!(!i||o.token!==i||!ve(w.requestId))){if(w.type==="cancel"){u?.requestId===w.requestId&&I("cancelled");return}if(w.type==="ack"){u?.requestId===w.requestId&&le(w.sequence)&&u.ack?.sequence===w.sequence&&typeof w.ok=="boolean"&&u.ack.finish(w.ok);return}if(!(w.type!=="start"||!Re(w.context)||w.context.route!==e.location.href)){if(u){u.requestId!==w.requestId&&v({type:"done",requestId:w.requestId,context:w.context,summary:{...Se("error"),status:"unavailable",code:"scan-busy"}});return}u={requestId:w.requestId,context:{...w.context},controller:new AbortController,sequence:0},R(u)}}};e.addEventListener("message",l);let c=()=>I("route-changed");return e.addEventListener("popstate",c),()=>{r||(I("disposed"),r=!0,e.removeEventListener("message",l),e.removeEventListener("popstate",c),e.fetch===b&&(e.fetch=n),d="",i="",delete e.__CCN_SCAN_V110__)}}var Vt="CCN_RESOURCE_V110",$t=30*1024*1024,Wt=new Set(["image/png","image/jpeg","image/gif","image/webp","application/pdf","text/plain","text/markdown","text/csv","application/json","application/vnd.openxmlformats-officedocument.wordprocessingml.document"]),rt=t=>typeof t=="string"&&t.length>0&&t.length<=256&&!/[\u0000-\u0020\u007f]/.test(t);function Gt(t){if(typeof t!="string"||t.length>16384)return null;let e=t.trim();if(/^(?:sediment|file-service):\/\//.test(e))e=e.replace(/^(?:sediment|file-service):\/\//,"").split(/[?#]/)[0];else if(e.startsWith("https://"))try{let n=new URL(e);if(!["chatgpt.com","chat.openai.com"].includes(n.hostname))return null;e=decodeURIComponent(n.pathname.match(/^\/backend-api\/files\/download\/([^/]+)$/)?.[1]||"")}catch{return null}return/^file[-_][A-Za-z0-9_-]{1,180}$/.test(e)?e:null}function kn(t){if(!Re(t)||!O(t)||!be(t.conversationId)||typeof t.scope!="string"||t.scope.length>250)return!1;let e=":"+t.userKey+":"+t.workspaceKey;return t.scope==="account"+e||t.scope.startsWith("manual:")&&t.scope.endsWith(e)}function In(t){if(typeof t!="string"||t.length>16384)return null;try{let e=new URL(t);if(e.protocol!=="https:"||e.username||e.password||e.port&&e.port!=="443")return null;let n=e.hostname,r=/(^|\.)oaiusercontent\.com$/.test(n)||/^oaisd[a-z0-9-]+\.blob\.core\.windows\.net$/.test(n)||/^oaisd[a-z0-9.-]+\.s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$/.test(n),i=["chatgpt.com","chat.openai.com"].includes(n)&&/^\/backend-api\/files\/download\//.test(e.pathname);return r||i?e:null}catch{return null}}async function An(t,e){if(ee(e),!t.ok||!t.body||Number(t.headers.get("content-length"))>$t)throw new x("resource-unavailable");let n=(t.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();if(!Wt.has(n)&&n!==""&&n!=="application/octet-stream")throw new x("resource-type");let r=t.body.getReader(),i=[],d=0,u=()=>{r.cancel().catch(()=>{})};e.addEventListener("abort",u,{once:!0});try{for(;;){ee(e);let v=await r.read();if(v.done)break;if(d+=v.value.byteLength,d>$t)throw new x("resource-size");i.push(v.value)}if(ee(e),!d)throw new x("resource-empty");let a=new Uint8Array(d),f=0;for(let v of i)a.set(v,f),f+=v.byteLength;if(!Wt.has(n)){let v=I=>I.every((_,A)=>a[A]===_);if(n=v([137,80,78,71,13,10,26,10])?"image/png":v([255,216,255])?"image/jpeg":v([71,73,70,56])?"image/gif":v([82,73,70,70])&&a[8]===87&&a[9]===69&&a[10]===66&&a[11]===80?"image/webp":v([37,80,68,70,45])?"application/pdf":"",!n)throw new x("resource-type")}return{bytes:a,mime:n}}finally{e.removeEventListener("abort",u),r.cancel().catch(()=>{}),r.releaseLock()}}function ot(t=window){let e=t;if(e.__CCN_RESOURCE_V110__||!["https://chatgpt.com","https://chat.openai.com"].includes(e.location.origin))return()=>{};e.__CCN_RESOURCE_V110__=!0;let n=e.fetch,r="",i="",d=!1,u=null,a=null,f=new Map,v=()=>{for(let c of f.values())c.controller.abort()},I=async c=>Array.from(new Uint8Array(await e.crypto.subtle.digest("SHA-256",new TextEncoder().encode(c)))).map(s=>s.toString(16).padStart(2,"0")).join(""),_=(c,s=[])=>{r&&!d&&e.postMessage({channel:Vt,direction:"page",version:1,token:r,payload:c},e.location.origin,s)},A=function(c,s){try{let o=new URL(typeof c=="string"?c:c instanceof e.URL?c.href:c.url,e.location.href);if(o.origin===e.location.origin&&o.pathname.startsWith("/backend-api/")){let w=new e.Headers(s?.headers??(c instanceof e.Request?c.headers:void 0)).get("chatgpt-account-id");rt(w)&&(i&&w!==i&&v(),i=w)}}catch{}return n.call(e,c,s)};e.fetch=A;async function b(c,s){let o="",w="",m=c.controller.signal,h=()=>{if(ee(m),d||!f.has(c.requestId)||e.location.href!==c.context.route||u!==null&&u!==c.context.routeEpoch||a!==null&&a!==c.context.identityEpoch||w&&i&&w!==i)throw new x("resource-context-changed")},E=setInterval(()=>{try{h()}catch{c.controller.abort()}},100),k=setTimeout(()=>c.controller.abort(),45e3);try{h();let M=await n.call(e,new URL("/api/auth/session",e.location.origin).href,{method:"GET",credentials:"same-origin",redirect:"error",cache:"no-store",signal:m});if(!M.ok)throw new x("resource-session");let N=await Ne(M,m,512*1024);if(h(),!O(N)||!O(N.user)||!rt(N.user.id))throw new x("resource-session");if(w=i||(O(N.account)&&rt(N.account.id)?N.account.id:""),!w)throw new x("resource-workspace");let[q,V]=await Promise.all([I(N.user.id),I(w)]);if(h(),q!==c.context.userKey||V!==c.context.workspaceKey)throw new x("resource-context-changed");o=typeof N.accessToken=="string"&&N.accessToken.length<=16384?N.accessToken:"";let Z=new URL("/backend-api/files/download/"+encodeURIComponent(s),e.location.origin);Z.searchParams.set("post_id",""),Z.searchParams.set("inline","false");let T;for(let F=0;F<3;F++){h();let W={Accept:"application/json","chatgpt-account-id":w};o&&(W.Authorization="Bearer "+o);let B;try{B=await n.call(e,Z.href,{method:"GET",credentials:"same-origin",redirect:"error",cache:"no-store",signal:m,headers:W})}finally{delete W.Authorization}if(h(),B.status===429&&F<2){let U=et(B.headers.get("retry-after"),F);B.body?.cancel().catch(()=>{}),await tt(U,m);continue}if(!B.ok)throw new x("resource-metadata");T=await Ne(B,m,1024*1024);break}if(h(),!O(T)||T.status==="error")throw new x("resource-metadata");let L=In(T.download_url);if(!L)throw new x("resource-download-host");o="";let D=await n.call(e,L.href,{method:"GET",credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",signal:m}),$=await An(D,m);h();let z=$.bytes.buffer;_({type:"result",requestId:c.requestId,context:c.context,ok:!0,mime:$.mime,bytes:z},[z])}catch{_({type:"result",requestId:c.requestId,context:c.context,ok:!1})}finally{o="",w="",clearInterval(E),clearTimeout(k),f.delete(c.requestId)}}let R=c=>{if(d||c.source!==e||c.origin!==e.location.origin||!O(c.data))return;let s=c.data;if(s.channel===pe&&s.direction==="page"&&O(s.payload)){let h=s.payload;if(h.type==="route"&&le(h.epoch)){u=h.epoch;for(let E of f.values())h.epoch!==E.context.routeEpoch&&E.controller.abort()}if(h.type==="identity"&&le(h.epoch)){a=h.epoch;for(let E of f.values())(h.epoch!==E.context.identityEpoch||h.confirmed===!0&&(h.userKey!==E.context.userKey||h.workspaceKey!==E.context.workspaceKey))&&E.controller.abort()}return}if(s.channel!==Vt||s.direction!=="client"||s.version!==1||!ve(s.token)||!O(s.payload))return;let o=s.payload;if(o.type==="hello"){r&&r!==s.token&&v(),r=s.token,_({type:"ready"});return}if(s.token!==r||!r||!ve(o.requestId))return;if(o.type==="cancel"){f.get(o.requestId)?.controller.abort();return}let w=Gt(o.fileId);if(o.type!=="resolve"||!w||!kn(o.context)||o.context.route!==e.location.href||f.has(o.requestId))return;if(f.size>=4){_({type:"result",requestId:o.requestId,context:o.context,ok:!1});return}let m={requestId:o.requestId,context:{...o.context},controller:new AbortController};f.set(o.requestId,m),b(m,w)},l=()=>v();return e.addEventListener("message",R),e.addEventListener("popstate",l),()=>{d||(v(),d=!0,r="",i="",e.removeEventListener("message",R),e.removeEventListener("popstate",l),e.fetch===A&&(e.fetch=n),delete e.__CCN_RESOURCE_V110__)}}ot();nt();Ht();})();
