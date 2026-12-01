function getGroupAnagram(words){
   const group = new Map();
   for(let word of words){
    const count = new Array(26).fill(0);
    for(let ch of word){
        count[ch.charCodeAt(0) - 97]++
    }
    const key = count.join('#')
    if(!group.has(key)) group.set(key, []);
    group.get(key).push(word)
   }
   return [...group.values()]
}