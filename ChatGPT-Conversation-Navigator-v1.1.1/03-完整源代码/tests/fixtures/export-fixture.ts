import type { Conversation,MessageNode,Role } from '../../packages/core/types';
export function makeExportFixture():Conversation{
 const nodes:Record<string,MessageNode>={};
 function add(id:string,parentId:string|null,role:Role,content:string,extra:Partial<MessageNode>={}){const n:MessageNode={id,messageId:'msg-'+id,parentId,children:[],role,content,contentType:'text',createdAt:1767225600000+Object.keys(nodes).length*60000,updatedAt:1767225600000,revision:1,contentHash:'hash-'+id,source:'network',confidence:'authoritative',status:'complete',attachments:[],...extra};nodes[id]=n;if(parentId&&nodes[parentId])nodes[parentId].children.push(id);}
 add('root',null,'structural','INTERNAL SECRET',{hidden:true});
 add('u1','root','user','请解释双站定位的误差公式，并给出 Python 示例。',{bookmark:true,note:'课程重点：几何构型与误差传播。',tags:['数学','定位']});
 add('a1','u1','assistant',String.raw`## 一阶误差模型

两站的测角误差相互独立，标准差为 $\sigma_\theta$，距离分别为 $r_1,r_2$，交汇角为 $\gamma$。

$$
\mathrm{RMSE}=\frac{\sigma_\theta\sqrt{r_1^2+r_2^2}}{|\sin\gamma|}
$$

### 参数表

| 参数 | 含义 | 单位 |
| --- | --- | --- |
| $r_1,r_2$ | 目标与观测站的距离 | m |
| $\sigma_\theta$ | 测角标准差 | rad |
| $\gamma$ | 两条观测线的交汇角 | rad |

> 一阶近似适用于较小的角度误差。这里是导出格式示例，不是新的实验数据。

1. 将角度转换为弧度。
2. 计算几何距离。
   - 检查交汇角是否接近零。
   - 比较不同站位组合。

`+'```python\nimport math\ndef rmse(r1, r2, sigma_deg, gamma_deg):\n    sigma = math.radians(sigma_deg)\n    gamma = math.radians(gamma_deg)\n    return sigma * math.hypot(r1, r2) / abs(math.sin(gamma))\n\nprint(rmse(100, 120, 1, 70))\n```'+String.raw`

内联代码：`+'`print("继续")`'+String.raw`。参考资料：[KaTeX 支持函数](https://katex.org/docs/supported.html)。
`);
 add('u2','a1','user','继续');
 add('a2','u2','assistant','这是原始分支的后续内容。旧分支会保留，重复短消息不会合并。',{label:'原始解释'});
 add('u3','a2','user','继续');
 add('a3','u3','assistant','最后补充：先检查约束，再计算各候选的精度。',{attachments:[{id:'file-1',name:'参考数据.csv',kind:'file',available:false}]});
 add('u2-edit','a1','user','请改用协方差矩阵解释。',{label:'编辑后的问题'});
 add('a2-edit','u2-edit','assistant',String.raw`## 协方差表示

设 $J$ 是对测角误差的雅可比矩阵，则有

$$\Sigma_p = J\Sigma_\theta J^T.$$

这一分支与原始对话共享前两条消息。新增内容不会覆盖旧分支。

`+'```mermaid\nflowchart TD\n  A[测角误差] --> B[雅可比矩阵]\n  B --> C[位置协方差]\n```',{bookmark:true});
 return {id:'sample-conversation',scope:'private-account-should-not-export',title:'定位误差：分支记录与导出示例',nodes,currentNodeId:'a2-edit',activePath:['root','u1','a1','u2-edit','a2-edit'],updatedAt:1767226200000,lastRequestAt:1767226200000,completeness:'complete',source:'network'};
}
