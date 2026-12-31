<?php

namespace App\Enums;

// D-309：写真の読み取り（ai_requests）の結果。利用回数に数えるかは、これでは決めず is_counted で持つ
enum AiRequestStatus: string
{
    case Processing = 'processing';
    // 答えが届いた。項目がなかった・文字を読めなかった回も含む
    case Succeeded = 'succeeded';
    // AI側の失敗
    case Failed = 'failed';
}
