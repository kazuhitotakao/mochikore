<?php

namespace App\Enums;

// API-99：写真を読み取った結果。項目がなかった理由を、画面（SC-22-4）が分けて出す
enum PhotoReadingResult: string
{
    case Ok = 'ok';
    // 文字は読めたが、項目がない
    case NoItems = 'no_items';
    case Unreadable = 'unreadable';
}
