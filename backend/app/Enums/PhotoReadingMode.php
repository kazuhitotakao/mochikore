<?php

namespace App\Enums;

// D-311：写真の読み取り方。どのモデルで読むかは、読み取る部品（PhotoReader）が決める
enum PhotoReadingMode
{
    // ふだんの読み取り。安いモデルで読む
    case Normal;
    // 「くわしく読む」。同じ写真を、よく読めるモデルで読み直す
    case Detailed;
}
