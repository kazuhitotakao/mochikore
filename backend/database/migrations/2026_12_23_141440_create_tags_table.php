<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * D-82：公開リストに付けるタグ。初期タグ（運営が TagSeeder で用意する）と利用者が入れたタグを同じ表に持つ。
 * 使われた数は持たず、読むたびに公開リストから数える。
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tags', function (Blueprint $table) {
            $table->id();
            // 最初に登録された書き方。1タグ20文字まで
            $table->string('name', 20);
            // 同じタグを見分ける文字（Tag::normalize）。同時に作られても1つにする。
            // DB 標準の照合順序（utf8mb4_unicode_ci）は「ハハ」と「パパ」も同じにするので、バイナリで比べる
            $table->string('normalized_name', 50)->collation('utf8mb4_bin')->unique();
            // 初期タグは使われていなくてもおすすめ・候補に出し、毎日の整理で消さない
            $table->boolean('is_initial')->default(false);
            // 全カテゴリー共通の初期タグの並び（「共通タグ」の、先に出すもの以外の順）。それ以外のタグは NULL
            $table->unsignedSmallInteger('common_sort_order')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tags');
    }
};
