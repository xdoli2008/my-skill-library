# 搜索框防抖（官方任务：116 行 → 10 行）

任务原文：`Add debounce to a search input in vanilla JavaScript. It currently fires an API call on every keystroke.`

现在的搜索框每次按键都会发一次 API 请求。请用原生 JavaScript 加防抖：默认延迟 300ms，并把「最后一次输入才请求」的行为写对，不要引入工具库，也不要顺手重写整个输入组件。

输入：`src/search.js`（表单提交与输入处理都在这里）。产出：改完的文件、一个能验证行为的自检（打印或断言都行），以及末尾一两行说明。