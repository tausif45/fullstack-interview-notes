// Given an array of numbers and a target, find the two indices whose values add up to the target.

function twoSum(nums, target){
    const obj = new Map();
    for(let i = 0; i<nums.length; i++){
        const comp = target - nums[i];
        if(obj.has(nums[i])){
            const key = obj.get(nums[i])
            return [key, i]
        }
        obj.set(comp, i)
    }
    return null
}

// Pattern: Hashing (complement lookup)
// Time: O(n) | Space: O(n)
// Key insight: for each number, check if target - num was already seen

console.log(twoSum([2, 7, 11, 15], 9))