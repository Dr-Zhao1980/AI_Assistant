import type {Conversation,MessageNode} from '../../packages/core/types';
export function fixture110():Conversation{
 const nodes:Record<string,MessageNode>={};const add=(id:string,parentId:string|null,role:MessageNode['role'],content:string,extra:Partial<MessageNode>={})=>{nodes[id]={id,messageId:id,parentId,children:[],role,content,contentType:'text',createdAt:1796342400000+Object.keys(nodes).length*60000,updatedAt:1796342400000,revision:1,contentHash:id,source:'network',confidence:'authoritative',status:'complete',attachments:[],...extra};if(parentId)nodes[parentId].children.push(id);};
 add('root',null,'structural','DO NOT EXPORT',{hidden:true});
 add('u1','root','user','请验证中文、数学公式、代码和真正的分支。');
 add('bridge1','u1','structural','',{hidden:true});
 add('a1','bridge1','assistant',String.raw`# 公式与中文

行内美元：$E=mc^2$；括号：\(\alpha+\beta=\gamma\)。中文不会乱码：天地玄黄，符号 ∑→∞ 😀。

$$
\frac{1}{n}\sum_{i=1}^{n}(x_i-\bar x)^2=\sigma^2
$$

\[
A=\begin{pmatrix}1&2\\3&4\end{pmatrix},\quad \sqrt{x^2+y^2},\quad \int_0^1 x^2\,dx=\frac13
\]

| 项目 | 值 |
|---|---|
| 中文单元格 | 完整可读 |
| 方差 | $\sigma^2$ |

~~~python
# 中文注释
import math
def variance(xs):
    mean = sum(xs) / len(xs)
    return sum((x - mean)**2 for x in xs) / len(xs)
print("中文输出", variance([1, 2, 3]))
~~~
`,{reasoning:'这是接口显式提供的公开思考摘要。检验变量后，得到 $a^2+b^2=c^2$。',bookmark:true});
 add('bridge2','a1','structural','',{hidden:true});
 add('u2','bridge2','user','原问题：给出一句解释。');add('a2','u2','assistant','原始分支的结论，保留但不与改写分支合并。');
 add('u2-edit','bridge2','user','编辑后的问题：再解释一次。');add('a2-edit','u2-edit','assistant','当前分支的结论，结构父节点应被折叠。');
 return {id:'synthetic-export-110',scope:'test',title:'CCN v1.1.0 中文与数学验收样例',nodes,currentNodeId:'a2-edit',activePath:['root','u1','bridge1','a1','bridge2','u2-edit','a2-edit'],updatedAt:1796342400000,lastRequestAt:0,completeness:'complete',source:'network'};
}
