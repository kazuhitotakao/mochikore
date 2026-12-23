<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * D-82：カテゴリーごとのおすすめの初期タグ。共通でないタグは「カテゴリーに関連する初期タグ」、
 * 共通のタグ（tags.common_sort_order がある）は「そのカテゴリーで先に出す共通タグ」。
 * おすすめの順に使うだけで、選べるタグは制限しない。TagSeeder だけが書く。
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('category_tags', function (Blueprint $table) {
            $table->id();
            $table->foreignId('category_id')->constrained()->cascadeOnDelete();
            $table->foreignId('tag_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('sort_order');
            $table->unique(['category_id', 'tag_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('category_tags');
    }
};
